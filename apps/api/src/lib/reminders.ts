/**
 * Recordatorios: plazos que se acercan, plazos que se pasaron y acreditaciones por vencer.
 *
 * Cada uno deja su clave en ReminderLog dentro de la misma transacción que el aviso, así que
 * sale una sola vez aunque dos vueltas corran juntas. La clave lleva la fecha: si se
 * extiende el plazo es otra clave, y se avisa de nuevo.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { accreditationsExpiring, deadlineSoon, deadlinesMissed } from "./events.js";
import type { Db } from "./notify.js";
import { getSettings } from "./settings.js";
import { endOfLocalDay, isQuietHour, localDayKey, startOfLocalDay } from "./time.js";
import { trainingStatusWhere } from "./training-status.js";

const DAY_MS = 86_400_000;
/** De lo que venció antes ya no se avisa: la primera vuelta encuentra plazos de hace meses. */
const MISSED_DAYS = 3;
const KEEP_DAYS = 180;
/** Las claves duran más: la de una acreditación hace falta hasta que venza, y se avisa hasta 180 días antes. */
const KEEP_KEYS_DAYS = 365;

const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS);

/** Avisa lo que toque hoy, una sola vez por asunto. Devuelve cuántos avisos creó. */
export async function sendReminders(now: Date): Promise<number> {
  await cleanUp(now);
  const { deadlines, certificates, quietHours } = await getSettings();
  if (isQuietHour(now, quietHours)) {
    // Las fechas cambian a medianoche: sin esto, todos los correos saldrían de madrugada.
    return 0;
  }

  let sent = 0;
  const today = startOfLocalDay(now);
  for (const daysLeft of new Set(deadlines.remindDaysBefore)) {
    const from = startOfLocalDay(now, daysLeft);
    sent += await remindOnce({
      key: `plazo:${daysLeft}`,
      field: "expiresAt",
      where: {
        status: "ACTIVE",
        // Quien espera refuerzo no puede avanzar solo, así que no se le apura.
        reinforcementPending: false,
        // Si hoy se lo asignaron o se registró su capacitación, ese aviso ya le dijo la fecha.
        enrolledAt: { lt: today },
        OR: [{ trainedAt: null }, { trainedAt: { lt: today } }],
        expiresAt: { gte: from > now ? from : now, lte: endOfLocalDay(now, daysLeft) }
      },
      send: (tx, items) => deadlineSoon(tx, { items: items.map((item) => ({ ...item, dueAt: item.date })), daysLeft, now })
    });
  }
  sent += await remindOnce({
    key: "vencido",
    field: "expiresAt",
    where: { AND: [trainingStatusWhere("OVERDUE", now), { expiresAt: { gte: daysBefore(now, MISSED_DAYS), lt: now } }] },
    send: (tx, items) => deadlinesMissed(tx, { items: items.map((item) => ({ ...item, dueAt: item.date })), now })
  });
  sent += await remindOnce({
    key: "caduca",
    field: "accreditedUntil",
    where: { status: "COMPLETED", accreditedUntil: { gte: now, lte: endOfLocalDay(now, certificates.expiringDays) } },
    send: (tx, items) => accreditationsExpiring(tx, { items: items.map((item) => ({ ...item, validUntil: item.date })), now })
  });
  return sent;
}

type Item = { userId: string; courseId: string; courseTitle: string; date: Date };

/** Avisa de las asignaciones que cumplen con `where` y de las que todavía no se había avisado. */
async function remindOnce(input: {
  key: string;
  /** La fecha de la que se avisa. */
  field: "expiresAt" | "accreditedUntil";
  where: Prisma.EnrollmentWhereInput;
  send: (tx: Db, items: Item[]) => Promise<void>;
}): Promise<number> {
  const rows = await getPrisma().enrollment.findMany({
    where: { AND: [input.where, { user: { status: { not: "DISABLED" } }, course: { status: "PUBLISHED" } }] },
    orderBy: [{ [input.field]: "asc" }, { id: "asc" }],
    select: { id: true, userId: true, courseId: true, expiresAt: true, accreditedUntil: true, course: { select: { title: true } } }
  });
  const items = new Map(
    rows.flatMap((row) => {
      const date = row[input.field];
      return date
        ? [[`${input.key}:${row.id}:${localDayKey(date)}`, { userId: row.userId, courseId: row.courseId, courseTitle: row.course.title, date }]]
        : [];
    })
  );
  if (items.size === 0) {
    return 0;
  }
  return getPrisma().$transaction(
    async (tx) => {
      const fresh = await tx.reminderLog.createManyAndReturn({
        // En el mismo orden siempre: dos vueltas a la vez se esperan en lugar de trabarse.
        data: [...items.keys()].sort().map((key) => ({ key })),
        skipDuplicates: true
      });
      const keys = new Set(fresh.map((row) => row.key));
      const news = [...items].filter(([key]) => keys.has(key)).map(([, item]) => item);
      if (news.length > 0) {
        await input.send(tx, news);
      }
      return news.length;
    },
    // A miles de personas se les puede vencer el mismo día, y el resumen para TSC tiene que ser uno.
    { maxWait: 10_000, timeout: 10 * 60_000 }
  );
}

/** Una vez al día quita lo de hace más de medio año que ya nadie consulta. */
async function cleanUp(now: Date): Promise<void> {
  const { reminderLog, notification, notificationLog } = getPrisma();
  const { count } = await reminderLog.createMany({ data: { key: `limpieza:${localDayKey(now)}` }, skipDuplicates: true });
  if (count === 0) {
    return;
  }
  const createdAt = { lt: daysBefore(now, KEEP_DAYS) };
  await Promise.all([
    // Los de anuncios se quedan: de ahí sale a cuántos les llegó y cuántos lo leyeron.
    notification.deleteMany({
      where: { createdAt, readAt: { not: null }, OR: [{ linkType: null }, { linkType: { not: "announcement" } }] }
    }),
    notificationLog.deleteMany({ where: { createdAt } }),
    reminderLog.deleteMany({ where: { createdAt: { lt: daysBefore(now, KEEP_KEYS_DAYS) } } })
  ]);
}
