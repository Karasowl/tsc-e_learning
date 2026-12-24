/**
 * Refuerzos: lo que pasa entre un examen reprobado y el siguiente intento.
 *
 * Un examen está cerrado para una persona mientras tenga un refuerzo pendiente de él
 * en la vuelta actual. Al liberarlo se abre un intento más.
 */
import { examReleased, type TopicScore } from "./events.js";
import { holdEnrollment } from "./hold-enrollment.js";
import { staffToNotify, type Db } from "./notify.js";

export const REINFORCEMENT_METHODS = {
  EN_SITIO: "En sitio",
  LLAMADA: "Por llamada",
  VIDEOLLAMADA: "Por videollamada",
  PLATAFORMA: "En la plataforma"
} as const;
export type ReinforcementMethod = keyof typeof REINFORCEMENT_METHODS;

/** Cierra el examen y deja el caso a quien le toca: el responsable del servicio o quien imparte el curso. */
export async function openReinforcement(
  tx: Db,
  input: {
    userId: string;
    courseId: string;
    quizId: string;
    attemptId: string;
    cycle: number;
    topics: TopicScore[];
    /** Falso: reprobó con el curso en pausa o el examen retirado. Se guarda para cerrarlo cuando regrese. */
    closes?: boolean;
    now: Date;
  }
): Promise<string> {
  const [staff, managers, course] = await Promise.all([
    staffToNotify(tx, { courseId: input.courseId, personId: input.userId, permission: "TRAINING_RELEASE" }),
    tx.serviceManager.findMany({
      where: { service: { assignments: { some: { userId: input.userId, endedAt: null } } } },
      orderBy: { createdAt: "asc" },
      select: { userId: true }
    }),
    tx.course.findUniqueOrThrow({ where: { id: input.courseId }, select: { teacherId: true } })
  ]);
  const allowed = new Set(staff.filter((id) => id !== input.userId));
  const candidates = [...managers.map((manager) => manager.userId), course.teacherId];
  const assigneeId = candidates.find((id): id is string => id !== null && allowed.has(id)) ?? null;

  const created = await tx.reinforcement.create({
    data: {
      userId: input.userId,
      courseId: input.courseId,
      quizId: input.quizId,
      attemptId: input.attemptId,
      cycle: input.cycle,
      topics: input.topics,
      assigneeId,
      createdAt: input.now,
      ...(input.closes === false ? { status: "CANCELLED", resolvedAt: input.now } : {})
    }
  });
  await updateFlag(tx, input.userId, input.courseId);
  return created.id;
}

/**
 * Libera un refuerzo pendiente. Devuelve falso si alguien más ya lo había atendido, para
 * no abrir dos intentos por el mismo caso.
 */
export async function releaseReinforcement(
  tx: Db,
  input: { id: string; method: ReinforcementMethod; notes: string | null; resolvedById: string; now: Date }
): Promise<boolean> {
  const { userId, courseId, course, quiz } = await tx.reinforcement.findUniqueOrThrow({
    where: { id: input.id },
    select: { userId: true, courseId: true, quiz: { select: { title: true } }, course: { select: { title: true } } }
  });
  // Primero la asignación, como al pausar o renovar. Al revés, cada quien esperaría a lo que el otro ya apartó.
  await holdEnrollment(tx, userId, courseId);
  const { count } = await tx.reinforcement.updateMany({
    where: { id: input.id, status: "PENDING" },
    data: {
      status: "RELEASED",
      method: input.method,
      notes: input.notes,
      resolvedAt: input.now,
      resolvedById: input.resolvedById
    }
  });
  if (count === 0) {
    return false;
  }
  await updateFlag(tx, userId, courseId);
  await examReleased(tx, { userId, courseId, courseTitle: course.title, quizTitle: quiz.title, now: input.now });
  return true;
}

/** Ya no aplica: le quitaron el curso, lo pusieron en pausa o se renovó la vuelta. */
export async function cancelReinforcements(
  tx: Db,
  input: { userIds: string[]; courseIds: string[]; now: Date }
): Promise<void> {
  const where = { userId: { in: input.userIds }, courseId: { in: input.courseIds } };
  await tx.reinforcement.updateMany({
    where: { ...where, status: "PENDING" },
    data: { status: "CANCELLED", resolvedAt: input.now }
  });
  await tx.enrollment.updateMany({ where: { ...where, reinforcementPending: true }, data: { reinforcementPending: false } });
}

/**
 * El curso se retomó, o el examen se volvió a publicar: quien reprobó y a quien nadie reforzó
 * lo encuentra cerrado, como estaba. Solo cuenta su último intento de esta vuelta, y si ya le
 * abrieron otro después de reprobarlo.
 */
export async function reopenReinforcements(tx: Db, input: { courseId: string; userIds?: string[] }): Promise<void> {
  const { courseId, userIds = null } = input;
  const reopened = await tx.$queryRaw<Array<{ userId: string }>>`
    UPDATE "Reinforcement" AS item SET status = 'PENDING', "resolvedAt" = NULL
    FROM "Enrollment" AS mine, "Quiz" AS quiz, "QuizAttempt" AS attempt
    WHERE item."courseId" = ${courseId} AND item.status = 'CANCELLED'
      AND (${userIds}::text[] IS NULL OR item."userId" = ANY(${userIds}::text[]))
      AND mine."userId" = item."userId" AND mine."courseId" = item."courseId" AND mine.cycle = item.cycle
      AND mine.status IN ('ACTIVE', 'EXPIRED')
      AND quiz.id = item."quizId" AND quiz.status = 'PUBLISHED' AND quiz."lockOnFail"
      AND attempt.id = item."attemptId" AND attempt.status = 'FAILED'
      AND NOT EXISTS (
        SELECT 1 FROM "QuizAttempt" AS later
        WHERE later."userId" = item."userId" AND later."quizId" = item."quizId" AND later.cycle = item.cycle
          AND NOT later.preview AND later.status <> 'VOIDED' AND later."startedAt" > attempt."startedAt")
      AND NOT EXISTS (
        SELECT 1 FROM "Reinforcement" AS freed
        WHERE freed."userId" = item."userId" AND freed."quizId" = item."quizId" AND freed.cycle = item.cycle
          AND freed.status = 'RELEASED' AND freed."resolvedAt" > attempt."startedAt")
    RETURNING item."userId"`;
  await tx.enrollment.updateMany({
    where: { courseId, userId: { in: reopened.map((item) => item.userId) } },
    data: { reinforcementPending: true }
  });
}

/** La asignación recuerda si hay algún examen cerrado, para poder filtrarla rápido. */
async function updateFlag(tx: Db, userId: string, courseId: string): Promise<void> {
  const pending = await tx.reinforcement.count({ where: { userId, courseId, status: "PENDING" } });
  await tx.enrollment.updateMany({ where: { userId, courseId }, data: { reinforcementPending: pending > 0 } });
}
