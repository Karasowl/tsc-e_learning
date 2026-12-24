/**
 * Cola de correos automáticos. Lo que pasa en la plataforma deja su registro (lib/events) y
 * aquí se manda, uno por destinatario para que nadie vea la dirección de los demás.
 *
 * En `payload` se anota a quién ya le llegó (`delivered`) y qué falló (`problem`). Así, si
 * falla uno de varios, el reintento no les repite el correo a los otros.
 */
import type { NotificationLog, Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { getConfig } from "./config.js";
import { emailText, payloadOf, textsOf, type EmailAudience } from "./email-texts.js";
import { emailEnabled, renderEmail, sendEmail, webUrl } from "./email.js";
import { readNoticePrefs } from "./notify.js";
import { listText } from "./text.js";

const MINUTE_MS = 60_000;
/** Cuánto se espera después de cada intento fallido. Tras el último se da por perdido. */
const RETRY_MINUTES = [1, 5, 30, 120, 360];
/** Con más atraso que este, la noticia ya no le sirve a nadie. */
const MAX_AGE_MS = 7 * 24 * 60 * MINUTE_MS;
/** Tiempo de sobra para mandar un registro. Si el servidor se apaga a la mitad, luego se retoma. */
const CLAIM_MS = 60 * MINUTE_MS;

type Recipient = { to: string; audience: EmailAudience };
/** `failure`: falla del servicio de correo, que les pasaría igual a todos los que siguen. */
type Attempt = { log: NotificationLog; failure: unknown };

/**
 * Manda los que ya tocan, del más viejo al más nuevo. Devuelve cuántos salieron. Si el
 * servicio de correo no contesta se detiene ahí y lanza, con todo ya guardado.
 */
export async function deliverEmails(now: Date): Promise<number> {
  if (!emailEnabled()) {
    return 0;
  }
  const { notificationLog } = getPrisma();
  const due = {
    status: "PENDING",
    OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }]
  } satisfies Prisma.NotificationLogWhereInput;

  await notificationLog.updateMany({
    where: { ...due, createdAt: { lt: new Date(now.getTime() - MAX_AGE_MS) } },
    data: { status: "FAILED", nextAttemptAt: null }
  });
  const logs = await notificationLog.findMany({
    where: due,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: getConfig().notificationsWorker.batch,
    select: { id: true }
  });

  let sent = 0;
  for (const { id } of logs) {
    const result = await attempt({ id, ...due }, now);
    sent += result?.log.status === "SENT" ? 1 : 0;
    if (result?.failure) {
      throw new Error("El servicio de correo no está aceptando envíos", { cause: result.failure });
    }
  }
  return sent;
}

/** Lo intenta en el momento porque alguien lo pidió. Null si ya salió o se está mandando. */
export function retryEmail(id: string, now: Date): Promise<Attempt | null> {
  return attempt({ id, status: { in: ["FAILED", "SKIPPED"] } }, now, true);
}

/** Por qué no ha salido, dicho para quien administra. */
export function emailProblem(log: Pick<NotificationLog, "status" | "payload">): string | null {
  const { problem, error } = payloadOf(log.payload);
  if (log.status === "SENT") {
    return null;
  }
  if (typeof problem === "string") {
    return problem;
  }
  if (log.status === "SKIPPED") {
    return noAddress(log);
  }
  if (log.status !== "FAILED") {
    return null;
  }
  // Los de antes guardaban aquí la respuesta del servidor de correo, que no es para enseñarse.
  return error ? "No se pudo entregar." : "Se quedó esperando más de 7 días y ya no se mandó.";
}

// ---------------------------------------------------------------------------
// Un registro
// ---------------------------------------------------------------------------

/** Aparta el registro si cumple con `where`, lo manda a quien le falte y anota cómo quedó. */
async function attempt(where: Prisma.NotificationLogWhereInput, now: Date, byHand = false): Promise<Attempt | null> {
  const { notificationLog } = getPrisma();
  const [log] = await notificationLog.updateManyAndReturn({
    where,
    data: { status: "PENDING", nextAttemptAt: new Date(now.getTime() + CLAIM_MS) }
  });
  if (!log) {
    return null;
  }
  const save = (data: Prisma.NotificationLogUpdateInput) => notificationLog.update({ where: { id: log.id }, data });
  const payload = payloadOf(log.payload);

  const { recipients, reason } = await recipientsOf(log, byHand);
  if (recipients.length === 0) {
    return {
      log: await save({ status: "SKIPPED", nextAttemptAt: null, payload: { ...payload, problem: reason } }),
      failure: null
    };
  }

  const delivered = textsOf(payload.delivered);
  const refused: string[] = [];
  let { providerId } = log;
  let failure: unknown = null;
  for (const { to, audience } of recipients) {
    if (delivered.includes(to)) {
      continue;
    }
    const { subject, action, ...body } = emailText(log, audience);
    const message = { to, subject, ...renderEmail({ ...body, action: { label: action.label, url: webUrl(action.path) } }) };
    try {
      providerId = await sendEmail(message);
    } catch (error) {
      if (isAboutRecipient(error)) {
        refused.push(to);
        continue;
      }
      failure = error;
      break;
    }
    delivered.push(to);
    await save({ providerId, payload: { ...payload, delivered } });
  }

  const problem = failure
    ? serviceProblem(failure)
    : refused.length > 0
      ? `No se pudo entregar a ${listText(refused, 3)}. Puede que la dirección esté mal escrita o ya no exista.`
      : null;
  const wait = problem && !byHand ? RETRY_MINUTES[log.attempts] : undefined;
  return {
    log: await save({
      status: !problem ? "SENT" : wait ? "PENDING" : "FAILED",
      attempts: log.attempts + 1,
      nextAttemptAt: wait ? new Date(now.getTime() + wait * MINUTE_MS) : null,
      sentTo: [...new Set([...delivered, ...recipients.map((recipient) => recipient.to)])],
      payload: { ...payload, delivered, problem }
    }),
    failure
  };
}

/** A quién le toca hoy. Mientras esperaba, la persona pudo cambiar de correo, apagarlos o darse de baja. */
async function recipientsOf(log: NotificationLog, byHand: boolean): Promise<{ recipients: Recipient[]; reason: string }> {
  const { audience, ruleId } = payloadOf(log.payload);
  const reason = noAddress(log);

  if (audience === "STAFF" || !log.userId) {
    // Quien lo reintenta casi siempre viene de corregir una dirección en la regla.
    const rule =
      byHand && typeof ruleId === "string"
        ? await getPrisma().notificationRule.findFirst({ where: { id: ruleId, updatedAt: { gt: log.createdAt } }, select: { recipients: true } })
        : null;
    return { recipients: (rule?.recipients ?? log.sentTo).map((to) => ({ to, audience: "STAFF" })), reason };
  }

  const person = await getPrisma().user.findUnique({
    where: { id: log.userId },
    select: { email: true, status: true, notificationPrefs: true }
  });
  const email = person?.email?.trim().toLowerCase();
  if (audience !== "PERSON") {
    // Los registros de antes juntaban en uno solo a la persona y a TSC.
    return { recipients: log.sentTo.map((to) => ({ to, audience: to === email ? "PERSON" : "STAFF" })), reason };
  }
  if (!person || person.status === "DISABLED") {
    return { recipients: [], reason: `La cuenta de ${personName(log)} está dada de baja.` };
  }
  if (!readNoticePrefs(person.notificationPrefs).email) {
    return { recipients: [], reason: `${personName(log)} apagó los correos en su perfil.` };
  }
  return { recipients: email?.includes("@") ? [{ to: email, audience }] : [], reason };
}

// ---------------------------------------------------------------------------
// Causas
// ---------------------------------------------------------------------------

function personName({ payload }: Pick<NotificationLog, "payload">): string {
  const name = payloadOf(payload).personName ?? payloadOf(payload).studentName;
  return typeof name === "string" ? name : "Esta persona";
}

const noAddress = (log: Pick<NotificationLog, "payload">) => `${personName(log)} no tiene un correo registrado.`;

/** En qué paso falló, como lo dice nodemailer. */
const failureStep = (error: unknown) => ({ code: "", command: "", ...(error instanceof Error ? error : {}) });

/** No aceptaron esa dirección. Lo demás (conexión, cuenta, límite de envíos) le pasaría igual al siguiente. */
function isAboutRecipient(error: unknown): boolean {
  const { code, command } = failureStep(error);
  // "API" es una dirección que ni siquiera se pudo leer.
  return code === "EENVELOPE" && ["RCPT TO", "API"].includes(command);
}

/** Sin copiar lo que contestó el servidor de correo: trae direcciones internas y nombres de usuario. */
function serviceProblem(error: unknown): string {
  switch (failureStep(error).code) {
    case "EAUTH":
      return "El servicio de correo no aceptó la cuenta de la plataforma. Avisa a soporte.";
    case "EENVELOPE":
    case "EMESSAGE":
      return "El servicio de correo rechazó el envío. Si se repite, avisa a soporte: puede que se llegara al límite de correos por día.";
    default:
      return "No hubo conexión con el servicio de correo.";
  }
}
