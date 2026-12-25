/** Qué se puede hacer cuando un examen no está abierto, dicho igual antes de presentarlo y en el resultado. */
import type { CourseDetail, ExamState, LessonItem } from "@/lib/contract";
import { lessonPath, lessonsOf } from "../learn/progress";

export type ClosedState = Exclude<ExamState, "READY" | "IN_PROGRESS">;

export const CLOSED_TITLE: Record<ClosedState, string> = {
  PASSED: "Ya aprobaste este examen",
  LOCKED_COURSE: "Primero acredita otro curso",
  LOCKED_LESSONS: "Todavía te faltan clases",
  LOCKED_SESSION: "Te falta la capacitación en sitio",
  REINFORCEMENT: "Primero va tu refuerzo",
  NO_ATTEMPTS: "Necesitas otro intento",
  PAUSED: "Por ahora no lo puedes presentar",
  UNAVAILABLE: "Este examen no está disponible"
};

const openLessons = (course: CourseDetail | undefined): LessonItem[] => (course ? lessonsOf(course).filter((lesson) => !lesson.locked) : []);

/**
 * El botón que lo resuelve. Qué clase o qué examen sigue lo dice la API. Si depende de alguien
 * más, lo que sí puede hacer es repasar. Null: no hay nada que repasar.
 */
export function wayOut(
  course: CourseDetail | undefined,
  courseId: string,
  review: LessonItem | null | undefined = openLessons(course)[0]
): { label: string; href: string } {
  const page = `/cursos/${courseId}`;
  if (course && course.next.href !== page) {
    return { label: course.next.kind === "CLOSED" ? "Ir al curso que va antes" : course.next.label, href: course.next.href };
  }
  return review ? { label: "Repasar las clases", href: lessonPath(courseId, review.id) } : { label: "Ir a mi curso", href: page };
}
