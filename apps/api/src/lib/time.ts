/**
 * Fechas en la hora de México. El servidor corre en hora universal, así que "hoy",
 * "vence el viernes" o "no molestar de noche" se calculan aquí y no con los métodos
 * locales de Date.
 */
export const TIME_ZONE = process.env.APP_TIME_ZONE || "America/Mexico_City";

const DAY_MS = 86_400_000;

const partsFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23"
});

export type LocalParts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

export function localParts(date: Date): LocalParts {
  const values: Record<string, number> = {};
  for (const part of partsFormat.formatToParts(date)) {
    if (part.type !== "literal") {
      values[part.type] = Number(part.value);
    }
  }
  return {
    year: values.year!,
    month: values.month!,
    day: values.day!,
    hour: values.hour!,
    minute: values.minute!,
    second: values.second!
  };
}

/** Diferencia entre la hora local y la universal en ese momento, en milisegundos. */
function zoneOffset(date: Date): number {
  const p = localParts(date);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Momento que corresponde a una hora de reloj en México. */
export function fromLocal(year: number, month: number, day: number, hour = 0, minute = 0, second = 0, ms = 0): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const first = new Date(guess - zoneOffset(new Date(guess)));
  // Segunda pasada por si el primer cálculo cruzó un cambio de horario.
  return new Date(guess - zoneOffset(first));
}

/** Día de calendario en México, como "2026-12-23". */
export function localDayKey(date: Date): string {
  const p = localParts(date);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Último instante del día de hoy más `plusDays`. Así "tienes 15 días" incluye el día 15 completo. */
export function endOfLocalDay(date: Date, plusDays = 0): Date {
  const p = localParts(date);
  return fromLocal(p.year, p.month, p.day + plusDays, 23, 59, 59, 999);
}

export function startOfLocalDay(date: Date, plusDays = 0): Date {
  const p = localParts(date);
  return fromLocal(p.year, p.month, p.day + plusDays);
}

/** Días de calendario de `now` a `date`: 0 es hoy, 1 mañana, -1 ayer. */
export function daysUntil(date: Date, now: Date): number {
  const a = localParts(date);
  const b = localParts(now);
  return Math.round((Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day)) / DAY_MS);
}

/** Suma meses sin saltarse de mes: el 31 de enero más un mes es el 28 o 29 de febrero. */
export function addLocalMonths(date: Date, months: number): Date {
  const p = localParts(date);
  const target = new Date(Date.UTC(p.year, p.month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return fromLocal(target.getUTCFullYear(), target.getUTCMonth() + 1, Math.min(p.day, lastDay), p.hour, p.minute, p.second);
}

const longDate = new Intl.DateTimeFormat("es-MX", { timeZone: TIME_ZONE, day: "numeric", month: "long", year: "numeric" });
const shortDate = new Intl.DateTimeFormat("es-MX", { timeZone: TIME_ZONE, day: "numeric", month: "short", year: "numeric" });
const dateTime = new Intl.DateTimeFormat("es-MX", {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "long",
  hour: "numeric",
  minute: "2-digit",
  hour12: true
});

const clock = new Intl.DateTimeFormat("es-MX", { timeZone: TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true });

/** "a las 9:30 a.m.", "a la 1:00 p.m." */
export function atTime(date: Date): string {
  return `${localParts(date).hour % 12 === 1 ? "a la" : "a las"} ${clock.format(date)}`;
}

/** "23 de diciembre de 2026" */
export function formatLongDate(date: Date): string {
  return longDate.format(date);
}

/** "23 dic 2026" */
export function formatShortDate(date: Date): string {
  return shortDate.format(date);
}

/** "23 de diciembre, 9:30 a.m." */
export function formatDateTime(date: Date): string {
  return dateTime.format(date);
}

export type QuietHours = { enabled: boolean; from: number; to: number };

/** Verdadero si a esa hora no se debe molestar. Entiende horarios que cruzan la medianoche. */
export function isQuietHour(date: Date, quiet: QuietHours): boolean {
  if (!quiet.enabled || quiet.from === quiet.to) {
    return false;
  }
  const { hour } = localParts(date);
  return quiet.from < quiet.to ? hour >= quiet.from && hour < quiet.to : hour >= quiet.from || hour < quiet.to;
}

/** Cuándo mandar un aviso al teléfono: ahora mismo o, si es de noche, al abrir el día. */
export function nextPushTime(now: Date, quiet: QuietHours): Date {
  if (!isQuietHour(now, quiet)) {
    return now;
  }
  const p = localParts(now);
  const sameDay = p.hour < quiet.to;
  return fromLocal(p.year, p.month, p.day + (sameDay ? 0 : 1), quiet.to);
}
