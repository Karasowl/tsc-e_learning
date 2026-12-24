/** A quién de TSC le llega copia de cada correo automático, y cuáles salieron. */
import { NotificationEventType, type NotificationLog, type NotificationRule, type Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { EmailLogPage, EmailLogRow, EmailRule, Ok } from "../contract.js";
import { logAdminAction, type AuditActionName } from "../lib/audit.js";
import { authorizeAdmin, type AuthContext } from "../lib/auth.js";
import { emailProblem, retryEmail } from "../lib/email-queue.js";
import { EMAIL_EVENT_LABELS, emailText, payloadOf } from "../lib/email-texts.js";
import { emailEnabled } from "../lib/email.js";
import { conflict, idParams, notFound, pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { transaction } from "../lib/notify.js";
import { listText } from "../lib/text.js";
import { iso } from "../lib/views.js";

const EMAIL_STATUS = ["PENDING", "SENT", "FAILED", "SKIPPED"] as const;

const ruleInput = z.object({
  event: z.enum(NotificationEventType),
  recipients: z
    .array(z.string().trim().toLowerCase().max(160).pipe(z.email()))
    .min(1, "Escribe al menos un correo.")
    .max(20, "Son 20 correos como máximo.")
    .transform((emails) => [...new Set(emails)]),
  enabled: z.boolean()
});
type RuleInput = z.output<typeof ruleInput>;

const logQuery = pageQuery.extend({ status: z.enum(EMAIL_STATUS).optional() });

const emailRule = (row: NotificationRule): EmailRule => ({
  id: row.id,
  event: row.eventType,
  eventLabel: EMAIL_EVENT_LABELS[row.eventType],
  recipients: row.recipients,
  enabled: row.enabled
});

const ruleData = ({ event, recipients, enabled }: RuleInput) => ({
  eventType: event,
  recipients,
  enabled,
  subject: EMAIL_EVENT_LABELS[event]
});

const logSelect = {
  id: true,
  eventType: true,
  userId: true,
  courseId: true,
  payload: true,
  sentTo: true,
  status: true,
  attempts: true,
  createdAt: true
} satisfies Prisma.NotificationLogSelect;

const emailStatus = (stored: string): EmailLogRow["status"] => EMAIL_STATUS.find((status) => status === stored) ?? "PENDING";

function emailLogRow(log: Pick<NotificationLog, keyof typeof logSelect>): EmailLogRow {
  const { audience } = payloadOf(log.payload);
  const forStaff = audience === "STAFF" || !log.userId;
  return {
    id: log.id,
    event: log.eventType,
    eventLabel: EMAIL_EVENT_LABELS[log.eventType],
    subject: emailText(log, forStaff ? "STAFF" : "PERSON").subject,
    to: log.sentTo,
    status: emailStatus(log.status),
    date: iso(log.createdAt),
    attempts: log.attempts,
    problem: emailProblem(log),
    personId: forStaff ? null : log.userId
  };
}

/** "Examen reprobado a rh@ejemplo.com y gerencia@ejemplo.com, encendida". */
const ruleText = (rule: NotificationRule) =>
  `${EMAIL_EVENT_LABELS[rule.eventType]} a ${listText(rule.recipients)}, ${rule.enabled ? "encendida" : "apagada"}`;

const note = (request: FastifyRequest, auth: AuthContext, action: AuditActionName, rule: NotificationRule, summary: string) =>
  logAdminAction({ actorId: auth.userId, action, summary, targetType: "EMAIL_RULE", targetId: rule.id, logger: request.log });

/** Estos correos llevan nombres y calificaciones: hace falta poder ver expedientes. */
async function authorizeEmails(request: FastifyRequest): Promise<AuthContext> {
  await authorizeAdmin(request, "PEOPLE_VIEW");
  return authorizeAdmin(request, "ANNOUNCEMENTS_PUBLISH");
}

export async function registerEmailRoutes(server: FastifyInstance) {
  server.get("/email-rules", async (request): Promise<EmailRule[]> => {
    await authorizeEmails(request);
    const rows = await getPrisma().notificationRule.findMany({ orderBy: [{ eventType: "asc" }, { createdAt: "asc" }, { id: "asc" }] });
    return rows.map(emailRule);
  });

  server.post("/email-rules", async (request, reply): Promise<EmailRule> => {
    const auth = await authorizeEmails(request);
    const data = ruleData(parse(ruleInput, request.body));
    const { rule, isNew } = await transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('reglas-de-correo', 0))`;
      // Un doble toque no deja dos reglas iguales.
      const same = await tx.notificationRule.findFirst({
        where: { eventType: data.eventType, enabled: data.enabled, recipients: { equals: data.recipients } }
      });
      return same ? { rule: same, isNew: false } : { rule: await tx.notificationRule.create({ data }), isNew: true };
    });
    if (isNew) {
      await note(request, auth, "NOTIFICATION_RULE_CREATED", rule, `Creó la regla de correo: ${ruleText(rule)}.`);
    }
    reply.code(201);
    return emailRule(rule);
  });

  server.put("/email-rules/:id", async (request): Promise<EmailRule> => {
    const auth = await authorizeEmails(request);
    const { id } = parse(idParams, request.params);
    const data = ruleData(parse(ruleInput, request.body));
    const before = await getPrisma().notificationRule.findUnique({ where: { id } });
    if (!before) {
      throw notFound("Esa regla de correo ya no existe.");
    }
    const rule = await getPrisma().notificationRule.update({ where: { id }, data });
    if (ruleText(before) !== ruleText(rule)) {
      await note(request, auth, "NOTIFICATION_RULE_UPDATED", rule, `Cambió una regla de correo. Antes: ${ruleText(before)}. Ahora: ${ruleText(rule)}.`);
    }
    return emailRule(rule);
  });

  server.delete("/email-rules/:id", async (request): Promise<Ok> => {
    const auth = await authorizeEmails(request);
    const { id } = parse(idParams, request.params);
    const rule = await getPrisma().notificationRule.findUnique({ where: { id } });
    if (rule && (await getPrisma().notificationRule.deleteMany({ where: { id } })).count > 0) {
      await note(request, auth, "NOTIFICATION_RULE_DELETED", rule, `Borró la regla de correo: ${ruleText(rule)}.`);
    }
    return { ok: true };
  });

  server.get("/email-log", async (request): Promise<EmailLogPage> => {
    await authorizeEmails(request);
    const { status, ...query } = parse(logQuery, request.query);
    const [rows, groups] = await Promise.all([
      getPrisma().notificationLog.findMany({
        where: status ? { status } : {},
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...pageArgs(query),
        select: logSelect
      }),
      getPrisma().notificationLog.groupBy({ by: ["status"], _count: true })
    ]);
    const counts: EmailLogPage["counts"] = { PENDING: 0, SENT: 0, FAILED: 0, SKIPPED: 0 };
    for (const group of groups) {
      counts[emailStatus(group.status)] += group._count;
    }
    const total = status ? counts[status] : groups.reduce((sum, group) => sum + group._count, 0);
    return { ...pageResult(rows.map(emailLogRow), total, query), counts };
  });

  server.post("/email-log/:id/retry", async (request): Promise<EmailLogRow> => {
    await authorizeEmails(request);
    const { id } = parse(idParams, request.params);
    const log = await getPrisma().notificationLog.findUnique({ where: { id }, select: logSelect });
    if (!log) {
      throw notFound("No encontramos ese correo.");
    }
    if (!emailEnabled()) {
      throw conflict("La plataforma todavía no puede mandar correos. Avisa a soporte.", "EMAIL_OFF");
    }
    const result = await retryEmail(id, new Date());
    if (!result) {
      return emailLogRow(await getPrisma().notificationLog.findUniqueOrThrow({ where: { id }, select: logSelect }));
    }
    if (result.failure) {
      request.log.error({ err: result.failure }, "El servicio de correo no aceptó un reintento");
    }
    if (result.log.status === "SKIPPED") {
      throw conflict(`${emailProblem(result.log)} Mientras siga así no hay a quién mandárselo.`, "NO_RECIPIENT");
    }
    return emailLogRow(result.log);
  });
}
