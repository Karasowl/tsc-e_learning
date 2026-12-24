/**
 * Avisos al teléfono. notify() los deja guardados con la hora a la que tocan y aquí se
 * mandan. Cada uno se aparta antes de salir: con dos servidores, o si uno se reinicia a la
 * mitad, ningún teléfono suena dos veces. Pase lo que pase, el aviso sigue en la bandeja.
 */
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { sendNotification, WebPushError } from "web-push";
import { getConfig, type AppConfig } from "./config.js";
import { escapeHtml, excerpt } from "./rich-text.js";
import { getSettings, type OrgSettings } from "./settings.js";
import { isQuietHour, nextPushTime } from "./time.js";

/** Lo que recibe el teléfono. `id` evita enseñarlo dos veces y `reads` es el aviso que queda leído al tocarlo: un resumen no lee ninguno. */
export type PushMessage = { id: string; title: string; body: string; href: string; reads: string | null };

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** Con más atraso que este ya no es noticia: se lee en la app, pero no suena. */
const MAX_LATE_MS = 12 * HOUR_MS;
const RETRY_AFTER_MS = 5 * MINUTE_MS;
const PEOPLE_PER_BATCH = 30;

/** Los que piden hacer algo pronto despiertan al teléfono aunque esté ahorrando batería. */
const URGENT = new Set(["DEADLINE", "EXAM", "REINFORCEMENT", "SESSION"]);

const deviceSelect = { id: true, userId: true, endpoint: true, p256dh: true, auth: true } satisfies Prisma.PushSubscriptionSelect;
type Device = Prisma.PushSubscriptionGetPayload<{ select: typeof deviceSelect }>;

const claimedSelect = {
  id: true,
  userId: true,
  kind: true,
  title: true,
  body: true,
  href: true,
  createdAt: true
} satisfies Prisma.NotificationSelect;
type ClaimedNotice = Prisma.NotificationGetPayload<{ select: typeof claimedSelect }>;

/**
 * Solo se le habla a los servicios de avisos de los navegadores. La dirección la manda el
 * teléfono: sin esto, cualquiera podría pedirle al servidor que llame a donde él quiera.
 */
export function isPushEndpoint(value: string): boolean {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password) {
    return false;
  }
  return (
    ["fcm.googleapis.com", "jmt17.google.com"].includes(url.hostname) ||
    [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"].some((domain) => url.hostname.endsWith(domain))
  );
}

/** Manda los que ya tocan, uno por persona aunque se le junten varios. Devuelve cuántos avisos salieron. */
export async function deliverPushes(now: Date): Promise<number> {
  const { push } = getConfig();
  if (!push) {
    // Para que no salgan todos juntos el día que se configuren las llaves.
    await keepInApp(dueBefore(now, 24 * HOUR_MS));
    return 0;
  }
  await keepInApp({
    OR: [
      dueBefore(now, MAX_LATE_MS),
      { ...dueBefore(now), readAt: { not: null } },
      { ...dueBefore(now), user: { OR: [{ status: { not: "ACTIVE" } }, { pushSubscriptions: { none: {} } }] } }
    ]
  });

  const { quietHours } = await getSettings();
  if (isQuietHour(now, quietHours)) {
    return 0;
  }

  let sent = 0;
  let problem: string | null = null;
  for (let batch = await claim(now); batch.length > 0; batch = await claim(now)) {
    const result = await deliverBatch(push, batch, quietHours, now);
    sent += result.sent;
    problem ??= result.problem;
  }
  if (sent === 0 && problem) {
    // Que a nadie le lleguen es una falla nuestra: el registro del servidor tiene que decir cuál.
    throw new Error(`No salió ningún aviso al teléfono: ${problem}`);
  }
  return sent;
}

/** Aviso de prueba a los teléfonos de una persona. Devuelve a cuántos llegó. */
export async function sendTestPush(userId: string): Promise<number> {
  const { push } = getConfig();
  if (!push) {
    return 0;
  }
  const devices = await getPrisma().pushSubscription.findMany({ where: { userId }, select: deviceSelect });
  const message = {
    id: `prueba-${randomUUID()}`,
    title: "Los avisos ya funcionan",
    body: "Así te van a llegar los de tu capacitación.",
    href: "/avisos",
    reads: null
  };
  const results = await deliver(
    push,
    devices.map((device) => ({ device, message, ttlSec: 60, urgent: true })),
    new Date()
  );
  return results.filter((result) => result.outcome === "SENT").length;
}

function dueBefore(now: Date, lateMs = 0) {
  return { pushedAt: null, pushAt: { lte: new Date(now.getTime() - lateMs) } } satisfies Prisma.NotificationWhereInput;
}

/** Ya no van a sonar: se quedan solo en la bandeja. */
async function keepInApp(where: Prisma.NotificationWhereInput): Promise<void> {
  await getPrisma().notification.updateMany({ where, data: { pushAt: null } });
}

/** Aparta todo lo que le toca a unas cuantas personas. Lo que otro servidor ya apartó no regresa. */
async function claim(now: Date): Promise<ClaimedNotice[]> {
  const { notification } = getPrisma();
  const people = await notification.groupBy({
    by: ["userId"],
    where: dueBefore(now),
    orderBy: { _min: { pushAt: "asc" } },
    take: PEOPLE_PER_BATCH
  });
  return notification.updateManyAndReturn({
    where: { ...dueBefore(now), userId: { in: people.map((person) => person.userId) } },
    data: { pushedAt: now },
    select: claimedSelect
  });
}

async function deliverBatch(
  push: PushKeys,
  batch: ClaimedNotice[],
  quietHours: OrgSettings["quietHours"],
  now: Date
): Promise<{ sent: number; problem: string | null }> {
  const noticesOf = new Map<string, ClaimedNotice[]>();
  for (const notice of batch) {
    noticesOf.set(notice.userId, [...(noticesOf.get(notice.userId) ?? []), notice]);
  }
  const ringsUntil = (notice: ClaimedNotice) => nextPushTime(notice.createdAt, quietHours).getTime() + MAX_LATE_MS;

  const devices = await getPrisma().pushSubscription.findMany({
    where: { userId: { in: [...noticesOf.keys()] } },
    select: deviceSelect
  });
  const results = await deliver(
    push,
    devices.map((device) => {
      const notices = noticesOf.get(device.userId) ?? [];
      const secondsLeft = Math.round((Math.max(...notices.map(ringsUntil)) - now.getTime()) / 1000);
      return {
        device,
        message: pushMessage(notices),
        ttlSec: Math.max(60, secondsLeft),
        urgent: notices.some((notice) => URGENT.has(notice.kind))
      };
    }),
    now
  );

  const peopleWith = (outcome: Outcome) =>
    new Set(results.filter((result) => result.outcome === outcome).map((result) => result.device.userId));
  const reached = peopleWith("SENT");
  const failed = peopleWith("RETRY");
  // Con que un teléfono haya sonado, la persona ya se enteró.
  const nextTry = nextPushTime(new Date(now.getTime() + RETRY_AFTER_MS), quietHours);
  const again = batch.filter(
    (notice) => failed.has(notice.userId) && !reached.has(notice.userId) && ringsUntil(notice) > nextTry.getTime()
  );
  await getPrisma().notification.updateMany({
    where: { id: { in: again.map((notice) => notice.id) } },
    data: { pushedAt: null, pushAt: nextTry }
  });

  return {
    sent: batch.filter((notice) => reached.has(notice.userId)).length,
    problem: results.find((result) => result.problem)?.problem ?? null
  };
}

/** Uno solo se manda tal cual. Si son varios, un resumen con lo urgente primero. */
export function pushMessage(notices: Array<Omit<ClaimedNotice, "userId">>): PushMessage {
  const [first, ...rest] = [...notices].sort(
    (a, b) => Number(URGENT.has(b.kind)) - Number(URGENT.has(a.kind)) || b.createdAt.getTime() - a.createdAt.getTime()
  );
  if (!first) {
    throw new Error("No hay avisos que mandar.");
  }
  if (rest.length === 0) {
    return { id: first.id, title: first.title, body: shortText(first.body ?? "", 160), href: first.href ?? "/avisos", reads: first.id };
  }
  const titles = [first, ...rest].map((notice) => shortText(notice.title, 80));
  return {
    id: first.id,
    title: `Tienes ${titles.length} avisos nuevos`,
    body: [...titles.slice(0, 3), ...(titles.length > 3 ? [`Y ${titles.length - 3} más`] : [])].join("\n"),
    href: "/avisos",
    reads: null
  };
}

/** `excerpt` espera texto con formato, y un aviso es texto simple: un "<" es solo un "<". */
const shortText = (text: string, max: number) => excerpt(escapeHtml(text), max);

// ---------------------------------------------------------------------------
// Envío
// ---------------------------------------------------------------------------

type PushKeys = NonNullable<AppConfig["push"]>;
type Job = { device: Device; message: PushMessage; ttlSec: number; urgent: boolean };
/** GONE: ese teléfono ya no recibe. RETRY: falla pasajera. REFUSED: no lo aceptan, y volver a intentarlo no sirve. */
type Outcome = "SENT" | "GONE" | "RETRY" | "REFUSED";
type Result = { device: Device; outcome: Outcome; problem: string | null };

/** Manda todo a la vez, anota cómo respondió cada teléfono y olvida los que ya no existen. */
async function deliver(push: PushKeys, jobs: Job[], now: Date): Promise<Result[]> {
  const results = await Promise.all(jobs.map(async (job) => ({ device: job.device, ...(await send(push, job)) })));
  const devicesWith = (...outcomes: Outcome[]) => ({
    id: { in: results.filter((result) => outcomes.includes(result.outcome)).map((result) => result.device.id) }
  });
  const { pushSubscription } = getPrisma();
  await Promise.all([
    pushSubscription.updateMany({ where: devicesWith("SENT"), data: { lastUsedAt: now, failedCount: 0 } }),
    pushSubscription.updateMany({ where: devicesWith("RETRY", "REFUSED"), data: { failedCount: { increment: 1 } } }),
    pushSubscription.deleteMany({ where: devicesWith("GONE") })
  ]);
  return results;
}

/** Nunca lanza: que un teléfono falle no puede dejar sin aviso a los demás. */
async function send(push: PushKeys, { device, message, ttlSec, urgent }: Job): Promise<Omit<Result, "device">> {
  try {
    await sendNotification(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify(message),
      { vapidDetails: push, TTL: ttlSec, urgency: urgent ? "high" : "normal", timeout: 10_000 }
    );
    return { outcome: "SENT", problem: null };
  } catch (error) {
    if (!(error instanceof WebPushError)) {
      return { outcome: "RETRY", problem: error instanceof Error ? error.message : String(error) };
    }
    if (error.statusCode === 404 || error.statusCode === 410) {
      return { outcome: "GONE", problem: null };
    }
    const passing = error.statusCode === 429 || error.statusCode >= 500;
    return { outcome: passing ? "RETRY" : "REFUSED", problem: `respuesta ${error.statusCode} ${error.body.slice(0, 200)}`.trim() };
  }
}
