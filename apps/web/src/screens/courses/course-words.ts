/** Direcciones, opciones y frases que se repiten al armar un curso. */
import type { CourseEditor, CourseKind, CourseStatus } from "@/lib/contract";
import { plural } from "@/lib/format";
import type { ChoiceOption } from "@/ui";

/** Lo más que mide el nombre de un curso, una sección, una clase o un examen. */
export const TITLE_MAX = 160;

export const coursePath = (id: string) => `/gestion/cursos/${id}`;
export const lessonPath = (id: string) => `/gestion/clases/${id}`;
export const quizPath = (id: string) => `/gestion/examenes/${id}`;
/** Así ve la clase un colaborador. */
export const lessonPreviewPath = (courseId: string, lessonId: string) => `/cursos/${courseId}/clase/${lessonId}`;

/** "el curso" o "las consignas", para no llamarle curso a lo que no lo es. */
export const THE_COURSE: Record<CourseKind, string> = { COURSE: "el curso", SITE_ORDERS: "las consignas" };

export const pendingText = (count: number) => `${count === 1 ? "Falta" : "Faltan"} ${plural(count, "cosa", "cosas")} para publicarlo`;

/** Las que TSC confirmó. Se puede escribir otra. */
export const SERVICE_LINES = ["Protección ejecutiva", "Custodia de mercancía", "Seguridad intramuros"];

type Audience = CourseEditor["audience"];
export const AUDIENCE: Record<Audience, ChoiceOption<Audience>> = {
  SELECTED: { value: "SELECTED", label: "A quien se le asigne", hint: "Tú o la administración escogen quién lo toma." },
  EVERYONE: { value: "EVERYONE", label: "A toda la empresa", hint: "Le llega solo a cada colaborador, también a los que entren después." },
  SERVICE: { value: "SERVICE", label: "A la gente de un servicio", hint: "Le llega solo a quien trabaje en los servicios que lo piden." }
};

type SurveyMode = CourseEditor["surveyMode"];
export const SURVEY: ReadonlyArray<ChoiceOption<SurveyMode>> = [
  { value: "SOMETIMES", label: "A veces", hint: "A algunas personas, al azar. Así no cansa." },
  { value: "ALWAYS", label: "Siempre", hint: "A todas, cada vez que terminan." },
  { value: "NEVER", label: "Nunca", hint: "No se le pregunta a nadie." }
];

type View = {
  title: string;
  lead: string;
  /** No hay ninguno así. */
  none: string;
};
const VIEWS: Record<CourseStatus, View> = {
  DRAFT: { title: "Cursos en borrador", lead: "Todavía no los ve nadie. Ábrelos para saber qué les falta.", none: "No hay cursos en borrador" },
  IN_REVIEW: { title: "Cursos en revisión", lead: "Esperan que alguien los revise y los publique.", none: "Ningún curso espera revisión" },
  PUBLISHED: { title: "Cursos publicados", lead: "Ya se pueden tomar.", none: "Todavía no hay cursos publicados" },
  ARCHIVED: { title: "Cursos archivados", lead: "Ya no se toman. Quien los acreditó conserva su constancia.", none: "No hay cursos archivados" }
};
export const viewOf = (status: string): View | null => (status in VIEWS ? VIEWS[status as CourseStatus] : null);
