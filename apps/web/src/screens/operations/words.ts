/** Fechas y citas como se dicen en la operación diaria. */
import type { IsoDate } from "@/lib/contract";
import { dateBrief, daysUntil, timeText } from "@/lib/format";

/** "Hoy, 4:00 p. m.", "Mañana, 10:00 a. m.", "26 dic, 9:00 a. m." */
export function dayAndTime(iso: IsoDate, now = new Date()): string {
  const days = daysUntil(iso, now);
  const day = days === 0 ? "Hoy" : days === 1 ? "Mañana" : days === -1 ? "Ayer" : dateBrief(iso, now);
  return `${day}, ${timeText(iso)}`;
}
