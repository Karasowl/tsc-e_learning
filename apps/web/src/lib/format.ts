/**
 * Fechas, números y plurales como se leen en TSC. Todo en hora del centro de México, sin
 * importar cómo esté puesto el teléfono.
 */
import type { IsoDate } from "./contract";

const ZONE = "America/Mexico_City";
const DAY = 86_400_000;

const make = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-MX", { timeZone: ZONE, ...options });

const SHORT = make({ day: "numeric", month: "short", year: "numeric" });
const NO_YEAR = make({ day: "numeric", month: "short" });
const LONG = make({ day: "numeric", month: "long", year: "numeric" });
const WEEKDAY = make({ weekday: "long", day: "numeric", month: "long" });
const TIME = make({ hour: "numeric", minute: "2-digit", hour12: true });
const PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23"
});

const clean = (text: string) => text.replace(/\./g, "").replace(/\s+/g, " ");

/** "3 de marzo de 2026" */
export const dateLong = (iso: IsoDate) => LONG.format(new Date(iso));
/** "3 mar 2026" */
export const dateShort = (iso: IsoDate) => clean(SHORT.format(new Date(iso)));
/** "3 mar" si es de este año. */
export const dateBrief = (iso: IsoDate, now = new Date()) =>
  dayKey(iso).slice(0, 4) === dayKey(now).slice(0, 4) ? clean(NO_YEAR.format(new Date(iso))) : dateShort(iso);
/** "martes, 3 de marzo" */
export const dateWeekday = (iso: IsoDate) => WEEKDAY.format(new Date(iso));
/** "9:05 a.m.", sin partirse en dos renglones. */
export const timeText = (iso: IsoDate) => TIME.format(new Date(iso)).replace(/\s+/g, "\u00a0");
/** "3 mar 2026, 9:05 a.m." */
export const dateTime = (iso: IsoDate) => `${dateShort(iso)}, ${timeText(iso)}`;

/** Día del calendario en México: "2026-03-03". */
export function dayKey(value: IsoDate | Date): string {
  return stamp(value).slice(0, 10);
}

function stamp(value: IsoDate | Date): string {
  const parts = Object.fromEntries(PARTS.formatToParts(new Date(value)).map((part) => [part.type, part.value]));
  // Al teclear un año el campo pasa por 0002 y 0020. Sin los ceros deja de ser una fecha.
  return `${parts.year?.padStart(4, "0")}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

/** Días de calendario que faltan. Cero es hoy, negativo ya pasó. */
export function daysUntil(iso: IsoDate, now = new Date()): number {
  return Math.round((Date.parse(dayKey(iso)) - Date.parse(dayKey(now))) / DAY);
}

/** "hoy", "ayer", "hace 3 días", "3 mar" */
export function agoText(iso: IsoDate, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (minutes >= 0 && minutes < 1) {
    return "ahora";
  }
  if (minutes >= 0 && minutes < 60) {
    return `hace ${minutes} min`;
  }
  const days = -daysUntil(iso, now);
  if (days === 0) {
    return `hoy, ${timeText(iso)}`;
  }
  if (days === 1) {
    return `ayer, ${timeText(iso)}`;
  }
  return days > 1 && days < 7 ? `hace ${days} días` : dateBrief(iso, now);
}

/** Plazo: "Vence hoy", "Vence en 3 días", "Venció hace 2 días", "Vence el 3 mar". */
export function dueText(daysLeft: number, iso?: IsoDate | null): string {
  if (daysLeft === 0) {
    return "Vence hoy";
  }
  if (daysLeft === 1) {
    return "Vence mañana";
  }
  if (daysLeft === -1) {
    return "Venció ayer";
  }
  if (daysLeft < 0) {
    return `Venció hace ${-daysLeft} días`;
  }
  return daysLeft > 14 && iso ? `Vence el ${dateBrief(iso)}` : `Vence en ${daysLeft} días`;
}

// ---------------------------------------------------------------------------
// Campos de fecha
// ---------------------------------------------------------------------------

/** Para <input type="date">. */
export const toDayField = (iso: IsoDate | null | undefined) => (iso ? dayKey(iso) : "");
/** Para <input type="datetime-local">. */
export const toMinuteField = (iso: IsoDate | null | undefined) => (iso ? stamp(iso).slice(0, 16) : "");

/** Un día del calendario de México como momento exacto: su primer o su último instante. */
export function fromDayField(day: string, edge: "start" | "end" = "start"): IsoDate | null {
  return fromMinuteField(day ? `${day}T${edge === "end" ? "23:59" : "00:00"}` : "", edge === "end" ? 59_999 : 0);
}

export function fromMinuteField(value: string, extraMs = 0): IsoDate | null {
  const asUtc = Date.parse(`${value}Z`);
  if (!value || Number.isNaN(asUtc)) {
    return null;
  }
  // Se corrige con la diferencia de horario de ese día, que el navegador sí conoce. Va con segundos y sin días enteros
  // porque al teclear el año se pasa por 0001 y 0002, y de otro modo la fecha brinca al día siguiente.
  const behind = asUtc - Date.parse(`${stamp(new Date(asUtc))}Z`);
  return new Date(asUtc + (((behind % DAY) + DAY) % DAY) + extraMs).toISOString();
}

// ---------------------------------------------------------------------------
// Números
// ---------------------------------------------------------------------------

const NUMBER = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1 });
export const numberText = (value: number) => NUMBER.format(value);

/** "3 cursos", "1 curso". */
export const plural = (count: number, one: string, many: string) => `${numberText(count)} ${count === 1 ? one : many}`;

/** "media hora", "1 hora", "2.5 horas". */
export const hoursText = (hours: number) => (hours === 0.5 ? "media hora" : plural(hours, "hora", "horas"));

/** Nunca redondea a favor: 79.96 se queda en 79.9 y no en 80. */
export function percentText(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return "Sin datos";
  }
  const cut = Math.floor(value * 10 + 1e-6) / 10;
  return `${NUMBER.format(cut)}%`;
}
/** Para una celda o un renglón: nada si todavía no hay calificación. */
export const scoreText = (value: number | null | undefined) => (value === null || value === undefined ? "" : percentText(value));

/** "45 min", "1 h 30 min", "90 s" */
export function minutesText(minutes: number): string {
  const seconds = Math.round(minutes * 60);
  if (seconds < 60 || seconds % 60 !== 0) {
    const whole = Math.floor(seconds / 60);
    return whole ? `${whole} min ${seconds % 60} s` : `${seconds} s`;
  }
  const hours = Math.floor(seconds / 3600);
  const rest = (seconds % 3600) / 60;
  return hours ? `${hours} h${rest ? ` ${rest} min` : ""}` : `${rest} min`;
}

/** Reloj del examen: "4:05", "1:02:09". */
export function clockText(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  return `${hours ? `${hours}:${two(Math.floor((seconds % 3600) / 60))}` : Math.floor(seconds / 60)}:${two(seconds % 60)}`;
}

export function sizeText(bytes: number | null | undefined): string {
  if (!bytes) {
    return "";
  }
  if (bytes < 1_000_000) {
    return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  }
  return bytes < 1_000_000_000 ? `${NUMBER.format(bytes / 1_000_000)} MB` : `${NUMBER.format(bytes / 1_000_000_000)} GB`;
}

// ---------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------

/** "Ana, Luis y 3 más" */
export function listText(items: string[], max = 3): string {
  if (items.length <= 1) {
    return items[0] ?? "";
  }
  if (items.length > max) {
    return `${items.slice(0, max).join(", ")} y ${items.length - max} más`;
  }
  return `${items.slice(0, -1).join(", ")} y ${items.at(-1)}`;
}

/** Para comparar o buscar sin acentos ni mayúsculas. */
export const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? (words[1]?.[0] ?? "") : "")).toUpperCase() || "?";
}

/** Celular como se lee: "722 123 4567". */
export function phoneText(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "").slice(-10);
  return digits.length === 10 ? `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}` : (phone ?? "");
}
