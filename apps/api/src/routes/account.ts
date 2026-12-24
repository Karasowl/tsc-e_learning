/** La cuenta propia: datos, foto, firma, contraseña y sesiones. Contrato, sección 1. */
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Me } from "../contract.js";
import { closeAccess } from "../lib/access-links.js";
import { closeSessions } from "../lib/account-changes.js";
import { logAdminAction } from "../lib/audit.js";
import { authenticate, authorizeStaff, can, renewedSession, replaceSession } from "../lib/auth.js";
import { savePrintable, SIGNATURE } from "../lib/certificate-design.js";
import { changesText } from "../lib/changes.js";
import {
  assertGoodPassword,
  checkPassword,
  hasPassword,
  isCurrentPassword,
  newPassword,
  passwordChange
} from "../lib/credentials.js";
import { HttpError, badRequest, conflict, forbidden, optionalText, parse, unauthorized } from "../lib/http.js";
import { accountById, emailField, phoneField, type Account } from "../lib/identity.js";
import { buildMe } from "../lib/me.js";
import { transaction } from "../lib/notify.js";
import { nameField } from "../lib/people.js";
import { savePerson } from "../lib/person-changes.js";
import { replaceImage } from "../lib/person-images.js";
import { withUpload } from "../lib/uploads.js";

/** Vacía es lo mismo que no mandarla. */
const currentPassword = z.string().max(200).optional();
const meInput = z.object({
  phone: phoneField,
  bio: optionalText(500),
  email: emailField,
  currentPassword,
  name: nameField.optional()
});
const passwordInput = z.object({ currentPassword, newPassword });

async function ownAccount(userId: string): Promise<Account> {
  const account = await accountById(userId);
  if (!account) {
    throw unauthorized();
  }
  return account;
}

/** Quien encuentra un teléfono con la sesión abierta no se puede quedar con la cuenta. */
async function assertOwnPassword(request: FastifyRequest, account: Account, password: string | undefined): Promise<void> {
  if (!password) {
    const message = "Escribe tu contraseña actual para confirmar que eres tú.";
    throw badRequest(message, { currentPassword: message });
  }
  if (!(await checkPassword({ account, identifier: account.id, password, ip: request.ip, signedIn: true }))) {
    const message = "Esa no es tu contraseña actual.";
    throw badRequest(message, { currentPassword: message });
  }
}

export async function registerAccountRoutes(server: FastifyInstance) {
  server.get("/me", async (request, reply): Promise<Me> => {
    const auth = await authenticate(request);
    const renewed = renewedSession(request);
    if (renewed) {
      reply.header("x-session-token", renewed);
      // Con la sesión abierta nadie vuelve a escribir su contraseña, pero hoy sí entró.
      await getPrisma().user.update({ where: { id: auth.userId }, data: { lastLoginAt: new Date() } });
    }
    return buildMe(auth.userId);
  });

  server.put("/me", async (request): Promise<Me> => {
    const auth = await authenticate(request);
    const { currentPassword: typed, ...data } = parse(meInput, request.body);
    const account = await ownAccount(auth.userId);
    if (data.name !== undefined && data.name !== account.displayName && !can(auth, "PEOPLE_MANAGE")) {
      throw forbidden("Tu nombre sale en tus constancias. Para corregirlo, pídelo a quien administra la plataforma.");
    }
    // Con cualquiera de los dos se entra, y al celular le mandan el enlace para recuperar el acceso.
    const changes = (field: "email" | "phone") => data[field] !== undefined && data[field] !== account[field];
    if ((changes("email") || changes("phone")) && hasPassword(account)) {
      await assertOwnPassword(request, account, typed);
    }
    const saved = await transaction((tx) => savePerson(tx, auth.userId, data, { auth, now: new Date() }));
    if (saved.length > 0) {
      await logAdminAction({
        actorId: auth.userId,
        action: "USER_UPDATED",
        summary: `${auth.displayName} cambió sus datos. ${changesText(saved)}`,
        targetType: "USER",
        targetId: auth.userId,
        logger: request.log
      });
    }
    return buildMe(auth.userId);
  });

  server.post("/me/photo", async (request): Promise<Me> => {
    const { userId } = await authenticate(request);
    return withUpload(request, { kinds: ["IMAGE"], maxMb: 10 }, async ({ file }) => {
      const asset = await file.save({ private: true, uploadedById: userId, title: "Foto" });
      await replaceImage(userId, "photo", asset.id);
      return buildMe(userId);
    });
  });

  server.delete("/me/photo", async (request): Promise<Me> => {
    const { userId } = await authenticate(request);
    await replaceImage(userId, "photo", null);
    return buildMe(userId);
  });

  // Solo firma quien capacita. Abrir una firma ocupa a toda la API un momento: por eso el freno.
  server.post("/me/signature", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request): Promise<Me> => {
    const { userId } = await authorizeStaff(request);
    return withUpload(request, { kinds: ["IMAGE"], maxMb: 5 }, async ({ file }) => {
      if (file.mimeType !== "image/png") {
        // Se dibuja encima de la constancia: con fondo blanco taparía el diseño.
        throw new HttpError(415, "La firma tiene que ser una imagen PNG con fondo transparente.", { code: "FILE_TYPE" });
      }
      const asset = await savePrintable(file, userId, SIGNATURE);
      await replaceImage(userId, "signature", asset.id);
      return buildMe(userId);
    });
  });

  server.delete("/me/signature", async (request): Promise<Me> => {
    const { userId } = await authenticate(request);
    await replaceImage(userId, "signature", null);
    return buildMe(userId);
  });

  server.post("/me/password", async (request): Promise<{ token: string }> => {
    const auth = await authenticate(request);
    const input = parse(passwordInput, request.body);
    const account = await ownAccount(auth.userId);
    // Con una temporal acaba de escribirla para entrar: no se le pide otra vez.
    const justTyped = account.mustChangePassword && !input.currentPassword;
    if (hasPassword(account) && !justTyped) {
      await assertOwnPassword(request, account, input.currentPassword);
    }
    assertGoodPassword(input.newPassword, account, "newPassword");
    if (await isCurrentPassword(account, input.newPassword, request.ip)) {
      const message = "Elige una contraseña distinta a la que ya tienes.";
      throw badRequest(message, { newPassword: message });
    }
    const change = await passwordChange(input.newPassword, request.ip);
    const updated = await transaction(async (tx) => {
      const [row] = await tx.user.updateManyAndReturn({
        where: { id: account.id, status: "ACTIVE", tokenVersion: account.tokenVersion },
        data: { ...change, mustChangePassword: false },
        select: { id: true, tokenVersion: true }
      });
      if (row) {
        await closeAccess(tx, row.id, new Date());
      }
      return row;
    });
    if (!updated) {
      throw conflict("Tu contraseña acaba de cambiar. Vuelve a entrar con la nueva.", "PASSWORD_CHANGED");
    }
    await logAdminAction({
      actorId: auth.userId,
      action: "USER_PASSWORD_RESET",
      summary: `${auth.displayName} cambió su contraseña`,
      targetType: "USER",
      targetId: auth.userId,
      logger: request.log
    });
    return { token: replaceSession(request, updated) };
  });

  server.post("/me/logout-others", async (request): Promise<{ token: string }> => {
    const auth = await authenticate(request);
    const updated = await closeSessions(auth.userId);
    await logAdminAction({
      actorId: auth.userId,
      action: "USER_SESSIONS_CLOSED",
      summary: `${auth.displayName} cerró su sesión en los demás equipos`,
      targetType: "USER",
      targetId: auth.userId,
      logger: request.log
    });
    return { token: replaceSession(request, updated) };
  });
}
