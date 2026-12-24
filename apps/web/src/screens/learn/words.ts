/** Frases que dicen lo mismo en el inicio, en la ficha del curso y en la clase. */
import type { IsoDate, LessonItem } from "@/lib/contract";
import { dateWeekday, daysUntil, timeText } from "@/lib/format";

/** Lo que trae una clase: con pocos datos en el teléfono conviene saber si es video. */
export const LESSON_KIND: Record<LessonItem["kind"], string> = {
  TEXT: "Lectura",
  VIDEO: "Video",
  RESOURCE: "Documento",
  MIXED: "Video y documentos"
};

export const dots = (...parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(" · ");

/** Pone el punto final, salvo que ya acabe en uno: "a las 9:00 a. m." no lleva dos. */
export const sentence = (text: string) => (text.endsWith(".") ? text : `${text}.`);

/** "hoy a las 9:00 a. m.", "mañana a la 1:00 p. m.", "el viernes, 25 de diciembre a las 9:00 a. m." */
export function whenText(iso: IsoDate): string {
  const days = daysUntil(iso);
  const day = days === 0 ? "hoy" : days === 1 ? "mañana" : `el ${dateWeekday(iso)}`;
  const time = timeText(iso);
  return `${day} a ${time.startsWith("1:") ? "la" : "las"} ${time}`;
}
