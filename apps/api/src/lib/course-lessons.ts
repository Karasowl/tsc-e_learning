/**
 * Las clases de un curso como le tocan a una persona: en su orden, cuáles ya terminó y
 * cuáles puede abrir. La ficha del curso, la clase y el momento de terminarla usan lo
 * mismo, para que una clase que se ve abierta siempre se pueda abrir.
 */
import type { EnrollmentStatus, Prisma } from "@prisma/client";
import type { LessonItem } from "../contract.js";
import { computeSequentialLessons, type CourseLock } from "./gating.js";
import { courseLocks } from "./learner-state.js";
import type { Db } from "./notify.js";

/** Por sección y por posición. Las que se quedaron sin sección van al final. */
export const LESSON_ORDER = [
  { module: { position: "asc" } },
  { position: "asc" },
  { id: "asc" }
] satisfies Prisma.LessonOrderByWithRelationInput[];

/** Minutos enteros. Null si nadie anotó cuánto dura. */
export function toMinutes(seconds: number | null): number | null {
  return seconds ? Math.max(1, Math.round(seconds / 60)) : null;
}

type CourseFacts = {
  /** Null: es del personal y lo ve en vista previa. */
  enrollment: EnrollmentStatus | null;
  published: boolean;
  lock: CourseLock;
};

/** Lo que detiene el curso completo, dicho en una frase. Null si nada lo detiene. */
export function courseStop({ enrollment, published, lock }: CourseFacts): string | null {
  if (enrollment === null) {
    return null;
  }
  if (enrollment === "SUSPENDED") {
    return "Tu curso está en pausa. Pregúntale a tu supervisor.";
  }
  if (!published) {
    return "Este curso no está disponible por ahora. Pregúntale a tu supervisor.";
  }
  return enrollment === "COMPLETED" ? null : lock.lockReason;
}

/**
 * Por qué está cerrada cada clase, o null si se puede abrir. Lo que la persona ya vio,
 * aunque fuera antes de renovar, se queda abierto para consultarlo. Solo la pausa cierra
 * todo.
 */
function lessonLocks(
  facts: CourseFacts,
  lessons: Array<{ id: string; title: string; done: boolean; seen: boolean }>
): Array<string | null> {
  const stop = courseStop(facts);
  const free = facts.enrollment === null || facts.enrollment === "COMPLETED";
  const pending = lessons.find((lesson) => !lesson.done);
  return computeSequentialLessons(lessons.map((lesson) => ({ ...lesson, completed: lesson.done }))).map((lesson) => {
    if (lesson.seen && facts.enrollment !== "SUSPENDED") {
      return null;
    }
    return stop ?? (lesson.locked && !free ? `Primero termina la clase "${pending!.title}".` : null);
  });
}

export type LearnerLesson = {
  id: string;
  title: string;
  kind: LessonItem["kind"];
  durationSec: number | null;
  module: { id: string; title: string } | null;
  done: boolean;
  /** Null: abierta. */
  lockReason: string | null;
};

/** Quien no está inscrito las ve todas abiertas: quien llama ya comprobó que es del personal. */
export async function courseLessons(
  client: Db,
  input: { userId: string; courseId: string }
): Promise<{ enrollment: EnrollmentStatus | null; stop: string | null; lessons: LearnerLesson[] }> {
  const { userId, courseId } = input;
  const [course, locks] = await Promise.all([
    client.course.findUniqueOrThrow({
      where: { id: courseId },
      select: {
        status: true,
        enrollments: { where: { userId }, select: { status: true } },
        lessons: {
          orderBy: LESSON_ORDER,
          select: {
            id: true,
            title: true,
            kind: true,
            durationSec: true,
            module: { select: { id: true, title: true } },
            progress: { where: { userId }, select: { completedAt: true, lastSeenAt: true } }
          }
        }
      }
    }),
    courseLocks(client, { userId, courseIds: [courseId] })
  ]);
  const facts: CourseFacts = {
    enrollment: course.enrollments[0]?.status ?? null,
    published: course.status === "PUBLISHED",
    lock: locks.get(courseId)!
  };
  const lessons = course.lessons.map(({ progress: [progress], ...lesson }) => {
    const done = Boolean(progress?.completedAt);
    return { ...lesson, done, seen: done || Boolean(progress?.lastSeenAt) };
  });
  const locked = lessonLocks(facts, lessons);
  return {
    enrollment: facts.enrollment,
    stop: courseStop(facts),
    lessons: lessons.map((lesson, index) => ({ ...lesson, lockReason: locked[index]! }))
  };
}
