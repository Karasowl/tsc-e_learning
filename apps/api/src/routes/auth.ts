/** Entrar, recuperar el acceso y activar una cuenta. Contrato, sección 1. */
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { OAuth2Client } from "google-auth-library";
import { z } from "zod";
import type { AccessLinkInfo, Ok, PublicInfo, Session } from "../contract.js";
import {
  LINK_LIFETIME,
  OWN_LINKS,
  createLinks,
  expireLinks,
  findLink,
  lockPeople,
  redeemLink,
  sendLink,
  unusableLink
} from "../lib/access-links.js";
import { logAdminAction } from "../lib/audit.js";
import { getConfig } from "../lib/config.js";
import { assertGoodPassword, checkPassword, givenPassword, newPassword } from "../lib/credentials.js";
import { emailEnabled } from "../lib/email.js";
import { HttpError, notFound, parse } from "../lib/http.js";
import { findAccount, mainIdentity, phoneField, type Account } from "../lib/identity.js";
import { AttemptLimiter, networkOf } from "../lib/limits.js";
import { openSession } from "../lib/me.js";
import { transaction } from "../lib/notify.js";
import { getSettings } from "../lib/settings.js";
import { listText, normalizePhone } from "../lib/text.js";

const MINUTE = 60_000;
const recoveries = new AttemptLimiter(3, 15 * MINUTE);
const recoveriesByAddress = new AttemptLimiter(30, 15 * MINUTE);

const identifier = z.string().trim().min(1).max(160);
const loginInput = z.object({ identifier, password: givenPassword, shared: z.boolean().default(false) });
const googleInput = z.object({ credential: z.string().min(1).max(5000), shared: z.boolean().default(false) });
const recoverInput = z.object({ identifier });
const tokenParams = z.object({ token: z.string().min(1).max(100) });
const activation = z.object({ password: newPassword, phone: phoneField, shared: z.boolean().default(false) });

export async function registerAuthRoutes(server: FastifyInstance) {
  server.get("/public/info", async (): Promise<PublicInfo> => {
    const { support } = await getSettings();
    return { googleClientId: getConfig().googleClientId ?? null, support };
  });

  server.post("/auth/login", async (request): Promise<Session> => {
    const input = parse(loginInput, request.body);
    const account = await findAccount(input.identifier);
    const matches = await checkPassword({ account, identifier: input.identifier, password: input.password, ip: request.ip });
    if (!account || !matches) {
      const { support } = await getSettings();
      throw new HttpError(
        401,
        `La contraseña no coincide con ese correo, celular o número de empleado. Si es tu primera vez, usa el enlace de activación que te mandaron o pide ayuda a ${support.name}.`,
        { code: "INVALID_CREDENTIALS" }
      );
    }
    return enter(server, account, input);
  });

  server.post("/auth/google", async (request): Promise<Session> => {
    const { credential, shared } = parse(googleInput, request.body);
    const email = await googleEmail(credential);
    const account = await findAccount(email);
    // Por correo y nada más: una cuenta invitada se activa con su enlace.
    if (!account || account.email?.toLowerCase() !== email || account.status === "INVITED") {
      const { support } = await getSettings();
      throw new HttpError(
        404,
        `No hay una cuenta activa con el correo ${email}. Si te mandaron un enlace de activación, úsalo primero. Si no, pide ayuda a ${support.name}.`,
        { code: "NO_ACCOUNT" }
      );
    }
    return enter(server, account, { shared });
  });

  server.post("/auth/recover", async (request): Promise<Ok> => {
    const input = parse(recoverInput, request.body);
    const network = networkOf(request.ip);
    const who = `${normalizePhone(input.identifier) ?? input.identifier.toLowerCase()}|${network}`;
    recoveries.assertAllowed(who);
    recoveriesByAddress.assertAllowed(network);
    recoveries.fail(who);
    recoveriesByAddress.fail(network);
    // Se contesta sin esperar: lo que tarde no puede decir si la cuenta existe.
    void sendRecovery(input.identifier, request.log).catch((error) =>
      request.log.error({ err: error }, "No se pudo mandar el enlace para recuperar el acceso")
    );
    return { ok: true };
  });

  server.get("/auth/invitation/:token", async (request): Promise<AccessLinkInfo> => {
    const link = await findLink(parse(tokenParams, request.params).token);
    if (link.state !== "VALID") {
      throw unusableLink(link.state);
    }
    return {
      purpose: link.purpose,
      name: link.account.displayName,
      identifier: mainIdentity(link.account)?.value ?? "",
      hasPhone: link.account.phone !== null
    };
  });

  server.post("/auth/invitation/:token/activate", async (request): Promise<Session> => {
    const { token } = parse(tokenParams, request.params);
    const input = parse(activation, request.body);
    let link = await findLink(token);
    if (link.state === "VALID") {
      assertGoodPassword(input.password, link.account, "password");
      const opened = await redeemLink(link, { password: input.password, phone: input.phone ?? null, ip: request.ip });
      if (opened) {
        const { id, displayName } = link.account;
        await logAdminAction({
          actorId: id,
          ...(link.purpose === "ACTIVATION"
            ? { action: "USER_INVITE_ACTIVATED", summary: `${displayName} activó su cuenta` }
            : { action: "USER_PASSWORD_RESET", summary: `${displayName} eligió una contraseña nueva con su enlace` }),
          targetType: "USER",
          targetId: id,
          logger: request.log
        });
        return openSession(server, opened, input);
      }
      link = await findLink(token);
    }
    // La cuenta sí se activó pero la respuesta no le llegó. Con la misma contraseña, entra.
    const { account, state } = link;
    if (state === "USED" && (await checkPassword({ account, identifier: token, password: input.password, ip: request.ip }))) {
      return enter(server, account, input);
    }
    throw unusableLink(state === "VALID" ? "USED" : state);
  });
}

/** Ya demostró quién es: se le abre la sesión, salvo que su cuenta esté suspendida. */
async function enter(server: FastifyInstance, account: Account, options: { shared?: boolean } = {}): Promise<Session> {
  if (account.status === "DISABLED") {
    const { support } = await getSettings();
    const contact = [support.whatsapp && `WhatsApp ${support.whatsapp}`, support.email].filter(Boolean);
    throw new HttpError(
      403,
      `Tu cuenta está suspendida. Para volver a entrar, habla con ${support.name}${contact.length > 0 ? `: ${listText(contact)}` : ""}.`,
      { code: "DISABLED" }
    );
  }
  if (account.status === "INVITED") {
    // Antes se podía dar una contraseña sin que la cuenta quedara activa.
    await getPrisma().user.updateMany({ where: { id: account.id, status: "INVITED" }, data: { status: "ACTIVE" } });
  }
  return openSession(server, account, options);
}

/** Correo que Google confirma que es de la persona. */
async function googleEmail(credential: string): Promise<string> {
  const { googleClientId } = getConfig();
  if (!googleClientId) {
    throw new HttpError(503, "Por ahora no se puede entrar con Google. Usa tu contraseña.", { code: "GOOGLE_OFF" });
  }
  const payload = await new OAuth2Client(googleClientId)
    .verifyIdToken({ idToken: credential, audience: googleClientId })
    .then((ticket) => ticket.getPayload())
    .catch(() => undefined);
  if (!payload?.email || !payload.email_verified) {
    throw new HttpError(401, "Google no pudo confirmar tu correo. Inténtalo otra vez o entra con tu contraseña.", {
      code: "INVALID_CREDENTIALS"
    });
  }
  return payload.email.toLowerCase();
}

async function sendRecovery(typed: string, log: FastifyBaseLogger): Promise<void> {
  const account = await findAccount(typed);
  if (!account?.email || account.status !== "ACTIVE" || !emailEnabled()) {
    return;
  }
  const { id, email } = account;
  const now = new Date();
  const link = await transaction(async (tx) => {
    await lockPeople(tx, [id]);
    // Con un doble toque, el segundo correo dejaría sin valer el que ya va en camino.
    const onItsWay = await tx.invitationToken.count({
      where: { userId: id, createdById: null, usedAt: null, expiresAt: { gt: now }, createdAt: { gt: new Date(now.getTime() - 2 * MINUTE) } }
    });
    if (onItsWay > 0) {
      return null;
    }
    const links = await createLinks(tx, {
      userIds: [id],
      purpose: "RECOVERY",
      lifetime: LINK_LIFETIME.OWN_RECOVERY,
      createdById: null,
      now
    });
    return links.get(id)!;
  });
  if (!link) {
    return;
  }
  try {
    await sendLink({ ...account, email }, link);
  } catch (error) {
    log.warn({ err: error, userId: id }, "No salió el correo para recuperar el acceso");
    // No llegó: que pueda pedir otro sin esperar.
    await expireLinks(getPrisma(), [id], new Date(), OWN_LINKS);
  }
}
