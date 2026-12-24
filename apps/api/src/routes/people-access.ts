/** Acceso y papeles de una persona: estado, roles, enlaces, contraseña temporal, foto y constancias de fuera. */
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AccessClosed, AccessLink, ExternalCertificate, Ok } from "../contract.js";
import { accessLink, closeAccess, createLinks, LINK_LIFETIME, lockPeople, trySendLink } from "../lib/access-links.js";
import { deleteUnused, reactivate, setRoles, suspend } from "../lib/account-changes.js";
import { assetUrl } from "../lib/asset-urls.js";
import { logAdminAction, type AuditActionName } from "../lib/audit.js";
import { authorize, type AuthContext } from "../lib/auth.js";
import { passwordChange, temporaryPassword } from "../lib/credentials.js";
import { dayField } from "../lib/day-input.js";
import { badRequest, conflict, forbidden, idParams, notFound, parse } from "../lib/http.js";
import { transaction } from "../lib/notify.js";
import { ROLE_LABEL, changeableRoles, manageablePerson, roleSchema, visiblePerson } from "../lib/people.js";
import { replaceImage } from "../lib/person-images.js";
import { personScope } from "../lib/scope.js";
import { listText } from "../lib/text.js";
import { endOfLocalDay } from "../lib/time.js";
import { removeUnusedAssets, withUpload } from "../lib/uploads.js";
import { externalCertificate, externalCertificateSelect } from "../lib/views.js";

const SUSPENDED = "Esta cuenta está suspendida. Reactívala primero.";

const certificateInput = z.object({
  title: z.string().trim().min(1).max(160),
  issuer: z.string().trim().min(1).max(160),
  issuedAt: dayField,
  validUntil: dayField
});

/** Anota algo que se le hizo a la cuenta de una persona. */
function log(request: FastifyRequest, auth: AuthContext, action: AuditActionName, personId: string, summary: string): Promise<void> {
  return logAdminAction({
    actorId: auth.userId,
    action,
    summary,
    targetType: "USER",
    targetId: personId,
    logger: request.log
  });
}

export async function registerPeopleAccessRoutes(server: FastifyInstance) {
  server.put("/people/:id/status", async (request): Promise<Ok> => {
    const auth = await authorize(request, "PEOPLE_MANAGE");
    const { id } = parse(idParams, request.params);
    const person = await manageablePerson(auth, id, "No puedes suspender tu propia cuenta. Pídeselo a otra persona que administre.");
    const { status } = parse(z.object({ status: z.enum(["ACTIVE", "DISABLED"]) }), request.body);
    const now = new Date();
    const changed = status === "DISABLED" ? await suspend(id, now) : await reactivate(id, { auth, now });
    if (changed) {
      const summary =
        status === "DISABLED"
          ? `Suspendió la cuenta de ${person.displayName}. Ya no puede entrar.`
          : `Reactivó la cuenta de ${person.displayName}, que estaba suspendida.`;
      await log(request, auth, "USER_STATUS_CHANGED", id, summary);
    }
    return { ok: true };
  });

  server.put("/people/:id/roles", async (request): Promise<Ok & AccessClosed> => {
    const auth = await authorize(request, "INSTRUCTORS_MANAGE");
    const person = await visiblePerson(auth, parse(idParams, request.params).id);
    if (person.id === auth.userId) {
      throw forbidden("Nadie cambia sus propios roles. Pídeselo a otro superadministrador.");
    }
    if (changeableRoles(auth, person).length === 0) {
      throw forbidden("Solo el superadministrador puede cambiar los roles de un administrador.");
    }
    const { roles } = parse(z.object({ roles: z.array(roleSchema).min(1).max(4) }), request.body);
    const { added, removed, needsLink } = await setRoles(person.id, roles, { auth, now: new Date() });
    const names = (list: typeof roles) => listText(list.map((role) => ROLE_LABEL[role]));
    const before = `Antes era ${names(person.roles)}.`;
    if (added.length > 0) {
      await log(request, auth, "USER_ROLE_GRANTED", person.id, `Nombró a ${person.displayName} ${names(added)}. ${before}`);
    }
    if (removed.length > 0) {
      await log(request, auth, "USER_ROLE_REVOKED", person.id, `Le quitó a ${person.displayName} el rol de ${names(removed)}. ${before}`);
    }
    return { ok: true, needsLink };
  });

  server.post("/people/:id/access-link", async (request): Promise<AccessLink> => {
    const auth = await authorize(request, "PEOPLE_MANAGE");
    const person = await manageablePerson(auth, parse(idParams, request.params).id);
    if (person.status === "DISABLED") {
      throw conflict(SUSPENDED, "DISABLED");
    }
    const purpose = person.status === "INVITED" ? "ACTIVATION" : "RECOVERY";
    const links = await transaction((tx) =>
      createLinks(tx, {
        userIds: [person.id],
        purpose,
        lifetime: LINK_LIFETIME[purpose],
        createdById: auth.userId,
        now: new Date()
      })
    );
    const link = links.get(person.id)!;
    const emailSent = await trySendLink(person, link, request.log);
    const what = purpose === "ACTIVATION" ? "activar su cuenta" : "elegir otra contraseña";
    const how = emailSent ? " y se lo mandó por correo" : "";
    await log(request, auth, "USER_ACCESS_SENT", person.id, `Sacó un enlace para que ${person.displayName} pueda ${what}${how}.`);
    return accessLink(person, link, emailSent);
  });

  server.post("/people/:id/temporary-password", async (request): Promise<{ password: string }> => {
    const auth = await authorize(request, "PEOPLE_MANAGE");
    const person = await manageablePerson(auth, parse(idParams, request.params).id);
    const password = temporaryPassword();
    const change = await passwordChange(password, request.ip);
    await transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id: person.id, status: { not: "DISABLED" } },
        data: { ...change, status: "ACTIVE", mustChangePassword: true }
      });
      if (count === 0) {
        throw conflict(SUSPENDED, "DISABLED");
      }
      await closeAccess(tx, person.id, new Date());
    });
    const summary = `Le puso una contraseña temporal a ${person.displayName}. Se cerraron sus sesiones y la cambia al entrar.`;
    await log(request, auth, "USER_PASSWORD_RESET", person.id, summary);
    return { password };
  });

  server.delete("/people/:id", async (request): Promise<Ok> => {
    const auth = await authorize(request, "PEOPLE_MANAGE");
    const person = await manageablePerson(auth, parse(idParams, request.params).id, "No puedes eliminar tu propia cuenta.");
    if (!(await deleteUnused(person))) {
      throw conflict(
        `${person.displayName} ya entró o tiene historia en la plataforma, y esa historia no se borra. Suspende su cuenta para que ya no entre.`,
        "HAS_HISTORY"
      );
    }
    await log(request, auth, "USER_DELETED", person.id, `Eliminó la cuenta de ${person.displayName}, que nunca se usó.`);
    return { ok: true };
  });

  server.post("/people/:id/photo", async (request): Promise<{ photoUrl: string }> => {
    const auth = await authorize(request, "PEOPLE_MANAGE");
    const person = await manageablePerson(auth, parse(idParams, request.params).id);
    return withUpload(request, { kinds: ["IMAGE"], maxMb: 10 }, async ({ file }) => {
      const asset = await file.save({ private: true, uploadedById: auth.userId, title: "Foto" });
      await replaceImage(person.id, "photo", asset.id);
      await log(request, auth, "USER_UPDATED", person.id, `${person.photoAssetId ? "Cambió" : "Puso"} la foto de ${person.displayName}.`);
      return { photoUrl: assetUrl(asset) };
    });
  });

  // -------------------------------------------------------------------------
  // Constancias que sacó en otro lado
  // -------------------------------------------------------------------------

  server.post("/people/:id/external-certificates", async (request): Promise<ExternalCertificate> => {
    const auth = await authorize(request, "PEOPLE_MANAGE");
    const person = await manageablePerson(auth, parse(idParams, request.params).id);
    return withUpload(request, { kinds: ["IMAGE", "DOCUMENT"], maxMb: 15, optional: true }, async ({ file, fields }) => {
      const input = parse(certificateInput, fields);
      const data = {
        title: input.title,
        issuer: input.issuer,
        issuedAt: input.issuedAt ?? null,
        // Vale hasta que termine ese día.
        validUntil: input.validUntil ? endOfLocalDay(input.validUntil) : null
      };
      if (data.issuedAt && data.validUntil && data.validUntil < data.issuedAt) {
        const message = "La vigencia termina antes de la fecha en que se expidió.";
        throw badRequest(message, { validUntil: message });
      }
      const { row, created } = await transaction(async (tx) => {
        await lockPeople(tx, [person.id]);
        const same = await tx.externalCertificate.findMany({ where: { ...data, userId: person.id }, select: externalCertificateSelect });
        const repeated = same.find((item) => Number(item.asset?.sizeBytes ?? 0) === (file?.sizeBytes ?? 0));
        if (repeated) {
          return { row: repeated, created: false };
        }
        const asset = await file?.save({ private: true, uploadedById: auth.userId, title: input.title }, tx);
        return {
          row: await tx.externalCertificate.create({
            data: { ...data, userId: person.id, assetId: asset?.id ?? null, createdById: auth.userId },
            select: externalCertificateSelect
          }),
          created: true
        };
      });
      if (created) {
        await log(request, auth, "USER_UPDATED", person.id, `Agregó al expediente de ${person.displayName} la constancia ${input.title}, de ${input.issuer}.`);
      }
      return externalCertificate(row);
    });
  });

  server.delete("/external-certificates/:id", async (request): Promise<Ok> => {
    const auth = await authorize(request, "PEOPLE_MANAGE");
    const found = await getPrisma().externalCertificate.findFirst({
      where: { id: parse(idParams, request.params).id, user: personScope(auth) },
      select: { id: true, title: true, issuer: true, assetId: true, userId: true }
    });
    if (!found) {
      throw notFound("Esa constancia ya no está en el expediente. Actualiza la pantalla.");
    }
    const person = await manageablePerson(auth, found.userId);
    const { count } = await getPrisma().externalCertificate.deleteMany({ where: { id: found.id } });
    if (count > 0) {
      await removeUnusedAssets([found.assetId]);
      await log(request, auth, "USER_UPDATED", person.id, `Quitó del expediente de ${person.displayName} la constancia ${found.title}, de ${found.issuer}.`);
    }
    return { ok: true };
  });
}
