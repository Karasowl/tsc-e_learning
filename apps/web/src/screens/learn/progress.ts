"use client";

/**
 * En qué va un curso, contando lo que se terminó sin señal y todavía no llega a TSC. La ficha y
 * la clase salen de aquí, para que las dos digan lo mismo.
 */
import { useEffect, useMemo, useRef } from "react";
import { useOnline } from "@/lib/connection";
import type { CourseCard, CourseDetail, ExamCard, LessonItem } from "@/lib/contract";
import { peek, useApi, warm, type Loadable } from "@/lib/data";
import { usePendingLessons } from "@/lib/outbox";
import { useQuery } from "@/lib/router";

/** Lo tiene acreditado hoy, aunque ya lo pueda renovar. */
export const isDone = ({ status }: CourseCard) => status === "COMPLETED";

/** TSC lo quitó por un tiempo: no se abre, sin importar en qué iba. */
export const isWithdrawn = ({ next, locked }: CourseCard) => next.kind === "CLOSED" && !locked;

/** En pausa o retirado: no lo puede tomar y nadie espera que lo haga. */
export const isOff = (course: CourseCard) => course.next.kind === "PAUSED" || isWithdrawn(course);

/** Se abre al acreditar otro curso. */
export const isAfterAnother = ({ next, locked }: CourseCard) => next.kind === "CLOSED" && locked;

export const lessonsOf = (course: CourseDetail): LessonItem[] => course.modules.flatMap((module) => module.lessons);

/**
 * Con esta marca en la dirección, quien arma el curso lo ve como lo recibe su gente y sin su propio
 * avance, aunque también lo lleve. Los enlaces de una vista previa siempre la llevan.
 */
export const PREVIEW = "?previa=1";
export const usePreview = () => useQuery({ previa: "" })[0].previa === "1";
export const asPreview = (href: string, preview: boolean | undefined) => (preview ? `${href}${PREVIEW}` : href);

export const coursePath = (id: string, preview?: boolean) => asPreview(`/cursos/${id}`, preview);
export const lessonPath = (courseId: string, lessonId: string, preview?: boolean) => asPreview(`/cursos/${courseId}/clase/${lessonId}`, preview);

/** En pausa, sin publicar o a la espera de otro curso: nada se abre hasta que eso cambie. */
export const isStopped = ({ next }: CourseDetail) => next.kind === "PAUSED" || next.kind === "CLOSED";

const UNSENT = "Falta mandar tu avance";
/** Terminó las clases sin señal y TSC todavía no lo sabe: lo que sigue se abre cuando llegue. */
export const isUnsent = ({ next }: CourseDetail) => next.kind === "WAIT" && next.label === UNSENT;

const whatIsMissing = (count: number) => (count === 1 ? "la clase que te falta" : `las ${count} clases que te faltan`);

/** El curso como queda con esas clases terminadas: abre la que sigue y dice a dónde va el botón. */
export function withDone(course: CourseDetail, ids: ReadonlySet<string>): CourseDetail {
  if (course.preview || isStopped(course) || !lessonsOf(course).some((lesson) => !lesson.done && ids.has(lesson.id))) {
    return course;
  }
  let open = true;
  const modules = course.modules.map((module) => ({
    ...module,
    lessons: module.lessons.map((lesson) => {
      const done = lesson.done || ids.has(lesson.id);
      const locked = lesson.locked && !open;
      open &&= done;
      return { ...lesson, done, locked };
    })
  }));
  const lessons = modules.flatMap((module) => module.lessons);
  const missing = lessons.filter((lesson) => !lesson.done);
  const [first] = missing;
  return {
    ...course,
    status: course.status === "NOT_STARTED" ? "IN_PROGRESS" : course.status,
    modules,
    lessonsDone: lessons.length - missing.length,
    next: first
      ? {
          kind: "LESSON",
          label: `Seguir en la clase ${lessons.indexOf(first) + 1} de ${lessons.length}`,
          href: lessonPath(course.id, first.id)
        }
      : { kind: "WAIT", label: UNSENT, href: `/cursos/${course.id}` },
    examList: course.examList.map((exam) =>
      exam.state === "LOCKED_LESSONS"
        ? { ...exam, stateText: first ? `Se abre al terminar ${whatIsMissing(missing.length)}.` : "Se abre en cuanto haya señal y se mande tu avance." }
        : exam
    )
  };
}

/**
 * Las clases que se terminaron en este teléfono. Una sale de pendientes un momento antes de que lo
 * demás llegue al día: sin esta memoria se vería otra vez sin terminar.
 */
function useFinished(): ReadonlySet<string> {
  const pending = usePendingLessons();
  const seen = useRef(new Set<string>());
  return useMemo(() => {
    pending.forEach((lesson) => seen.current.add(lesson));
    return new Set(seen.current);
  }, [pending]);
}

/**
 * Los cursos del inicio y de la lista, que vienen de TSC, como van de verdad: con lo que se terminó
 * sin señal. La ficha ya está en el teléfono, porque por ahí se pasa para abrir una clase.
 */
export function useAhead(courses: CourseCard[]): CourseCard[] {
  const finished = useFinished();
  return useMemo(
    () =>
      courses.map((course) => {
        const sheet = finished.size > 0 ? peek<CourseDetail>(`/courses/${course.id}`) : undefined;
        const ahead = sheet && withDone(sheet, finished);
        return ahead && ahead.lessonsDone > course.lessonsDone ? ahead : course;
      }),
    [courses, finished]
  );
}

/** now: lo que sigue. open: se puede abrir. wait: depende de alguien más. closed: todavía no. */
export type StepState = "done" | "now" | "open" | "wait" | "closed";
/** Con el curso en pausa, ni lo ya visto se puede abrir: por eso `href` va aparte de `state`. */
export type LessonStep = LessonItem & { number: number; state: StepState; reason: string | null; href: string | null };

/** Las clases por sección, numeradas de corrido, con el motivo de las que siguen cerradas. */
export function lessonSteps(course: CourseDetail): Array<{ id: string; title: string; lessons: LessonStep[] }> {
  const all = lessonsOf(course);
  const now = course.next.kind === "LESSON" && !course.preview ? all.find((lesson) => !lesson.done && !lesson.locked) : undefined;
  return course.modules.map(({ id, title, lessons }) => ({
    id,
    title,
    lessons: lessons.map((lesson) => {
      const number = all.indexOf(lesson) + 1;
      const state = lesson.done ? "done" : lesson.locked ? "closed" : lesson === now ? "now" : "open";
      // Si lo que está detenido es el curso, el motivo ya va arriba, una sola vez.
      const reason = state === "closed" && !isStopped(course) ? `Se abre al terminar la clase ${number - 1}` : null;
      return { ...lesson, number, state, reason, href: lesson.locked ? null : lessonPath(course.id, lesson.id, course.preview) };
    })
  }));
}

/** El examen que ya puede presentar o que dejó a medias. */
const readyExam = (course: CourseDetail): ExamCard | undefined =>
  course.examList.find((exam) => exam.state === "IN_PROGRESS" || exam.state === "READY");

/** A dónde se va después de una clase ya hecha: la que sigue, el examen o de regreso al curso. */
export function afterLesson(course: CourseDetail, lessonId: string): { href: string; label: string } {
  const lessons = lessonsOf(course);
  const following = lessons[lessons.findIndex((lesson) => lesson.id === lessonId) + 1];
  const missing = course.preview || isStopped(course) ? undefined : lessons.find((lesson) => !lesson.done);
  const next = following && !following.locked ? following : missing;
  if (next) {
    return { href: lessonPath(course.id, next.id, course.preview), label: "Siguiente" };
  }
  const exam = readyExam(course);
  return exam
    ? { href: asPreview(`/examen/${exam.id}`, course.preview), label: "Ir al examen" }
    : { href: coursePath(course.id, course.preview), label: "Regresar al curso" };
}

/**
 * La ficha del curso. De paso deja en el teléfono las clases que faltan, por si se va la señal.
 * `reading` es la que ya se está abriendo.
 */
export function useCourse(id: string, { reading, preview }: { reading?: string; preview?: boolean } = {}): Loadable<CourseDetail> {
  const course = useApi<CourseDetail>(`/courses/${id}`, preview ? { preview: 1 } : undefined);
  const finished = useFinished();
  const data = useMemo(() => course.data && withDone(course.data, finished), [course.data, finished]);

  const online = useOnline();
  const missing =
    online && course.data && !course.data.preview && !isStopped(course.data)
      ? lessonsOf(course.data)
          .filter((lesson) => !lesson.done && lesson.id !== reading)
          .map((lesson) => lesson.id)
          .join(" ")
      : "";
  useEffect(() => {
    let left = false;
    void (async () => {
      // De una en una: con poca señal, la que se está abriendo va primero.
      for (const lesson of missing.split(" ").filter(Boolean)) {
        if (left) {
          return;
        }
        await warm(`/lessons/${lesson}`, `/lessons/${lesson}?ahead=1`);
      }
    })();
    return () => {
      left = true;
    };
  }, [missing]);

  return { ...course, data };
}
