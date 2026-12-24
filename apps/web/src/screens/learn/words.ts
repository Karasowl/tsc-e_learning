/** Frases que dicen lo mismo en el inicio, en la ficha del curso y en la clase. */
import type { CourseCard, CourseDetail, IsoDate, LessonItem, SessionRow } from "@/lib/contract";
import { dateWeekday, daysUntil, listText, plural, timeText } from "@/lib/format";
import { progressText } from "@/parts/course";

/** Lo que trae una clase: con pocos datos en el teléfono conviene saber si es video. */
export const LESSON_KIND: Record<LessonItem["kind"], string> = {
  TEXT: "Lectura",
  VIDEO: "Video",
  RESOURCE: "Documento",
  MIXED: "Video y documentos"
};

/**
 * Debajo del avance, donde lo que falta ya se dice aparte: con cuánto lo acreditó, lo que pide si
 * va a empezar otra vuelta o cuántas clases lleva.
 */
export function amountText(course: CourseCard): string {
  const { status, lessonsDone: done, lessonsTotal: total } = course;
  if (status === "EXPIRED") {
    return progressText({ ...course, status: "NOT_STARTED", lessonsDone: 0 });
  }
  return status === "COMPLETED" || done === 0 ? progressText(course) : `${done} de ${plural(total, "clase", "clases")}`;
}

export const dots = (...parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(" · ");

/** Pone el punto final, salvo que ya acabe en uno: "a las 9:00 a. m." no lleva dos. */
export const sentence = (text: string) => (text.endsWith(".") ? text : `${text}.`);

/** Con el nombre del curso, el botón no cabría en un teléfono. Cuál es lo dice `priorText`. */
export const GO_TO_PRIOR = "Ir al curso que va antes";

/** Qué acreditar antes y, si no está en su lista, a quién pedírselo. */
export function priorText({ id, next, prerequisites }: CourseDetail): string {
  const missing = prerequisites.filter((item) => !item.done).map((item) => `"${item.title}"`);
  const ask = next.href === `/cursos/${id}` ? ` Pídele a tu supervisor que te ${missing.length > 1 ? "los" : "lo"} asigne.` : "";
  return `Primero acredita ${listText(missing, missing.length)}.${ask}`;
}

/** "Lugar: caseta 2." o "Es por videollamada." */
export const whereText = ({ place, meetingUrl }: Pick<SessionRow, "place" | "meetingUrl">) =>
  place ? sentence(`Lugar: ${place}`) : meetingUrl ? "Es por videollamada." : null;

/** "hoy a las 9:00 a. m.", "mañana a la 1:00 p. m.", "el viernes, 25 de diciembre a las 9:00 a. m." */
export function whenText(iso: IsoDate): string {
  const days = daysUntil(iso);
  const day = days === 0 ? "hoy" : days === 1 ? "mañana" : `el ${dateWeekday(iso)}`;
  const time = timeText(iso);
  return `${day} a ${time.startsWith("1:") ? "la" : "las"} ${time}`;
}
