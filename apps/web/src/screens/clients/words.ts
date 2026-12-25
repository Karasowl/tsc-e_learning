/** Lo que comparten las pantallas de clientes, servicios y reportes: cómo se ordenan y cómo se dicen. */
import type { Compliance, CourseKind, IsoDate } from "@/lib/contract";
import { dateLong, dayKey, fromDayField, phoneText, plural } from "@/lib/format";

/** Del que está peor al que está mejor. Lo que todavía no se puede medir va al final. */
export function worstFirst<T extends { name: string; compliance: Compliance }>(rows: readonly T[]): T[] {
  const rank = ({ compliance }: T) => compliance.percent ?? 101;
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "es"));
}

/** Para nombrar un curso a media frase: "las consignas de Planta Norte", "el curso Bitácora". */
export const courseWords = ({ title, kind }: { title: string; kind: CourseKind }) => (kind === "SITE_ORDERS" ? title : `el curso ${title}`);

/** "15 días", sin que el número se quede solo al final del renglón. */
export const daysText = (days: number) => plural(days, "día", "días").replace(" ", "\u00a0");

// ---------------------------------------------------------------------------
// Periodos
// ---------------------------------------------------------------------------

export type PeriodKey = "actual" | "anterior" | "trimestre" | "otro";
export const PERIODS: Array<{ value: PeriodKey; label: string }> = [
  { value: "anterior", label: "El mes pasado" },
  { value: "actual", label: "Este mes" },
  { value: "trimestre", label: "Últimos tres meses" },
  { value: "otro", label: "Otras fechas" }
];

/** Primer y último instante de cada atajo. Los tres meses son los que ya terminaron, y el mes en curso llega hasta hoy. */
export function periodDates(key: Exclude<PeriodKey, "otro">, now = new Date()): { from: IsoDate; to: IsoDate } {
  const today = dayKey(now);
  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const day = (months: number, date: number) => new Date(Date.UTC(year, month - 1 + months, date)).toISOString().slice(0, 10);
  const [from, to] = { actual: [day(0, 1), today], anterior: [day(-1, 1), day(0, 0)], trimestre: [day(-3, 1), day(0, 0)] }[key] as [string, string];
  return { from: fromDayField(from, "start")!, to: fromDayField(to, "end")! };
}

/** "del 1 al 30 de noviembre de 2026", sin repetir el mes ni el año. Igual que en el archivo. */
export function periodText(from: IsoDate, to: IsoDate): string {
  const [start, end] = [dayKey(from), dayKey(to)];
  if (start === end) {
    return `el ${dateLong(to)}`;
  }
  if (start.slice(0, 4) !== end.slice(0, 4)) {
    return `del ${dateLong(from)} al ${dateLong(to)}`;
  }
  const first = start.slice(0, 7) === end.slice(0, 7) ? String(Number(start.slice(8))) : dateLong(from).replace(` de ${start.slice(0, 4)}`, "");
  return `del ${first} al ${dateLong(to)}`;
}

/** Lo mismo, cuando abre renglón. */
export function periodLabel(from: IsoDate, to: IsoDate): string {
  const text = periodText(from, to);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const TITLE_MAX = 120;

/** "Capacitación de noviembre de 2026, Planta Norte" */
export function reportTitle(from: IsoDate, to: IsoDate, place: string): string {
  const [start, end] = [from, to].map((iso) => dateLong(iso).split(" de ").slice(1)) as [string[], string[]];
  const month = (parts: string[]) => parts.join(" de ");
  const when =
    month(start) === month(end) ? `de ${month(end)}` : `de ${start[1] === end[1] ? start[0] : month(start)} a ${month(end)}`;
  const title = `Capacitación ${when}${place ? `, ${place}` : ""}`;
  return title.length <= TITLE_MAX ? title : `${title.slice(0, TITLE_MAX - 1).trimEnd()}…`;
}

/** Por dónde se mandó, a media frase: "por correo", "en persona". Lo escrito a mano sale como se escribió. */
export const viaWords = (via: string) =>
  ({ WhatsApp: "por WhatsApp", Correo: "por correo" })[via] ?? via.charAt(0).toLowerCase() + via.slice(1);

// ---------------------------------------------------------------------------
// Contacto
// ---------------------------------------------------------------------------

/** Cómo se lee, cómo se marca y cómo se le escribe a un teléfono. Una extensión no recibe mensajes. */
export function phoneLinks(phone: string): { text: string; call: string; whatsapp: string | null } {
  const [main = "", extension] = phone.split(/\s*(?:extensi[oó]n|ext|x)[\s.:]*(?=\d)/i);
  const digits = main.replace(/\D/g, "").replace(/^00/, "").replace(/^521?(?=\d{10}$)/, "");
  const local = digits.length === 10;
  return {
    text: local && extension === undefined ? phoneText(digits) : phone,
    call: `tel:${local ? `+52${digits}` : digits}`,
    whatsapp: extension === undefined && digits.length >= 10 ? `https://wa.me/${local ? `52${digits}` : digits}` : null
  };
}

export const mapsUrl = (place: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;

/** Si un curso le toca a ese puesto. Sin puestos, es para todos. Se compara igual que en la API. */
export const appliesTo = (positions: readonly string[], position: string | null | undefined): boolean =>
  positions.length === 0 || positions.some((name) => name.trim().toLowerCase() === (position ?? "").trim().toLowerCase());
