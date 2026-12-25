/**
 * Días de calendario que alguien escribe o que vienen en un archivo: "2026-01-31" o
 * "31/01/2026". Se guardan a mediodía de México, para que en ningún lado se lean como el
 * día anterior.
 */
import { z } from "zod";
import { optionalText } from "./http.js";
import { fromLocal } from "./time.js";

// Con hora y minutos en cero es un día suelto que la web convirtió a texto ISO.
const ISO_DAY = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T00:00(?::00(?:\.0+)?)?Z)?$/;
const SPOKEN_DAY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

const DAY_HELP = "Escribe la fecha como 31/01/2026.";

/** Null si no es una fecha que exista. */
function readDay(text: string): Date | null {
  const value = text.trim();
  const iso = ISO_DAY.exec(value);
  const spoken = SPOKEN_DAY.exec(value);
  const [year, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : spoken
      ? [Number(spoken[3]), Number(spoken[2]), Number(spoken[1])]
      : [0, 0, 0];
  if (year === 0) {
    // Lo que la propia API mandó: un momento exacto.
    const moment = /^\d{4}-\d{2}-\d{2}T/.test(value) ? new Date(value) : null;
    return moment && !Number.isNaN(moment.getTime()) ? moment : null;
  }
  const real = new Date(Date.UTC(year, month - 1, day));
  const exists = real.getUTCMonth() === month - 1 && real.getUTCDate() === day && year >= 1940 && year <= 2100;
  return exists ? fromLocal(year, month, day, 12) : null;
}

/** Fecha opcional de un formulario. Vacía se guarda como null. */
export const dayField = optionalText(40).transform((value, context) => {
  const day = value ? readDay(value) : null;
  if (value && !day) {
    context.addIssue({ code: "custom", message: DAY_HELP });
  }
  return value === undefined ? undefined : day;
});
