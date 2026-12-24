/** Fechas, citas y horarios como se dicen en la operación diaria. */
import type { IsoDate, SessionRow } from "@/lib/contract";
import { dateBrief, dateShort, dateWeekday, dayKey, daysUntil, timeText } from "@/lib/format";

const NEAR: Record<number, string> = { [-1]: "Ayer", 0: "Hoy", 1: "Mañana" };

/** "Hoy, 4:00 p.m.", "Mañana, 10:00 a.m.", "26 dic, 9:00 a.m." */
export const dayAndTime = (iso: IsoDate, now = new Date()): string => `${NEAR[daysUntil(iso, now)] ?? dateBrief(iso, now)}, ${timeText(iso)}`;

/** "Hoy", "Mañana", "Viernes 25 de diciembre". El día de la semana es lo que la gente recuerda. */
export function dayName(iso: IsoDate, now = new Date()): string {
  const near = NEAR[daysUntil(iso, now)];
  if (near) {
    return near;
  }
  const day = dayKey(iso).slice(0, 4) === dayKey(now).slice(0, 4) ? dateWeekday(iso).replace(",", "") : dateShort(iso);
  return day.charAt(0).toUpperCase() + day.slice(1);
}

/** Dentro de una frase: "hoy", "mañana", "el viernes 25 de diciembre". */
export const onDay = (iso: IsoDate, now = new Date()): string =>
  `${daysUntil(iso, now) in NEAR ? "" : "el "}${dayName(iso, now).toLowerCase()}`;

type Slot = Pick<SessionRow, "startsAt" | "durationMin">;
const endOf = ({ startsAt, durationMin }: Slot) => (durationMin === null ? null : Date.parse(startsAt) + durationMin * 60_000);

/** "4:00 p.m. a 6:00 p.m.", o solo la hora si no se sabe cuánto dura. */
export function hoursText(slot: Slot): string {
  const end = endOf(slot);
  return end === null ? timeText(slot.startsAt) : `${timeText(slot.startsAt)} a ${timeText(new Date(end).toISOString())}`;
}

/**
 * En qué va una capacitación. COMING: todavía no es el día y no se pasa lista. TODAY: ya se puede.
 * LATE: ya terminó y nadie la ha cerrado.
 */
export type SessionMoment = "COMING" | "TODAY" | "LATE" | "DONE" | "CANCELLED";

export function momentOf(session: Slot & Pick<SessionRow, "status">, now = Date.now()): SessionMoment {
  if (session.status !== "SCHEDULED") {
    return session.status;
  }
  const days = daysUntil(session.startsAt, new Date(now));
  if (days > 0) {
    return "COMING";
  }
  const end = endOf(session);
  return (end === null ? days < 0 : end < now) ? "LATE" : "TODAY";
}
