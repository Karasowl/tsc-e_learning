/**
 * Fechas de un filtro o de un periodo. Quien escoge del 1 al 30 de noviembre espera los
 * dos días completos en hora de México, así que la hora que traigan no cuenta.
 */
import { z } from "zod";
import { badRequest } from "./http.js";
import { endOfLocalDay, fromLocal, localDayKey, startOfLocalDay } from "./time.js";

/** "2026-12-23" o un momento ISO, como el inicio de ese día en México. Null si no es una fecha. */
export function localDay(value: string): Date | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (day) {
    const date = fromLocal(Number(day[1]), Number(day[2]), Number(day[3]));
    // El 31 de febrero se recorre a marzo: esa fecha no existe.
    return localDayKey(date) === value ? date : null;
  }
  const moment = /^\d{4}-\d{2}-\d{2}T/.test(value) ? new Date(value) : null;
  return moment && !Number.isNaN(moment.getTime()) ? startOfLocalDay(moment) : null;
}

const day = z
  .string()
  .trim()
  .max(40)
  .transform((value, context) => {
    const date = localDay(value);
    if (!date) {
      context.addIssue({ code: "custom", message: "Escribe una fecha válida." });
      return z.NEVER;
    }
    return date;
  });

/** Desde el primer instante de ese día. */
export const fromDay = day;
/** Hasta el último instante de ese día. */
export const toDay = day.transform((date) => endOfLocalDay(date));

export function assertDayOrder(range: { from?: Date | undefined; to?: Date | undefined }): void {
  if (range.from && range.to && range.from > range.to) {
    throw badRequest("La fecha final tiene que ir después de la inicial.", { to: "Elige una fecha posterior a la inicial." });
  }
}

/** El mismo rango como filtro de la base. Null si no se pidió ninguna fecha. */
export function dayFilter(range: { from?: Date | undefined; to?: Date | undefined }): { gte?: Date; lte?: Date } | null {
  return range.from || range.to
    ? { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lte: range.to } : {}) }
    : null;
}
