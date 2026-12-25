/**
 * Avance de una persona en un curso y el momento en que queda acreditada.
 *
 * Un curso se acredita cuando están vistas todas sus clases, aprobados todos sus
 * exámenes publicados en la vuelta actual y, si el curso lo pide, registrada la
 * capacitación en sitio. En ese instante sale la constancia y se avisa.
 *
 * Una acreditación nunca se quita desde aquí: si mañana le agregan clases al curso,
 * quien ya lo acreditó sigue acreditado.
 */
import { awardCourseBadges } from "./gamification.js";
import { issueCertificate, validUntil } from "./issue-certificate.js";
import { courseAccredited } from "./events.js";
import type { Db } from "./notify.js";

export type ProgressResult = {
  progressPercent: number;
  completedAt: Date | null;
  /** Se acreditó justo ahora. */
  newlyCompleted: boolean;
  certificate: { id: string; folio: string } | null;
  xpDelta: number;
};

/**
 * `activity: false` es para cuando recalcula el sistema (cambió el curso o se volvió a
 * asignar) y no la persona: así no parece que estudió ese día.
 */
export async function refreshProgress(
  tx: Db,
  input: { userId: string; courseId: string; now: Date; activity?: boolean }
): Promise<ProgressResult> {
  const seen = input.activity === false ? {} : { lastActivityAt: input.now };
  const enrollment = await tx.enrollment.findUnique({
    where: { userId_courseId: { userId: input.userId, courseId: input.courseId } },
    include: {
      course: {
        select: {
          title: true,
          kind: true,
          teacherId: true,
          requiresSession: true,
          certificateEnabled: true,
          certificateValidityMonths: true,
          _count: { select: { lessons: true } },
          quizzes: { where: { status: "PUBLISHED" }, select: { id: true } }
        }
      }
    }
  });
  if (!enrollment) {
    return { progressPercent: 0, completedAt: null, newlyCompleted: false, certificate: null, xpDelta: 0 };
  }

  const quizIds = enrollment.course.quizzes.map((quiz) => quiz.id);
  const [lessonsDone, passed] = await Promise.all([
    tx.lessonProgress.count({
      where: { userId: input.userId, lesson: { courseId: input.courseId }, completedAt: { not: null } }
    }),
    quizIds.length === 0
      ? []
      : tx.quizAttempt.findMany({
          where: {
            userId: input.userId,
            quizId: { in: quizIds },
            status: "PASSED",
            preview: false,
            cycle: enrollment.cycle
          },
          select: { quizId: true, scorePercent: true }
        })
  ]);

  const best = new Map<string, number>();
  for (const attempt of passed) {
    best.set(attempt.quizId, Math.max(best.get(attempt.quizId) ?? 0, Number(attempt.scorePercent ?? 0)));
  }

  const totalLessons = enrollment.course._count.lessons;
  const totalSteps = totalLessons + quizIds.length;
  const doneSteps = Math.min(lessonsDone, totalLessons) + best.size;
  const meets = totalSteps > 0 && doneSteps >= totalSteps && (!enrollment.course.requiresSession || enrollment.trainedAt !== null);

  if (enrollment.status === "COMPLETED") {
    return {
      progressPercent: Number(enrollment.progressPercent),
      completedAt: enrollment.completedAt,
      newlyCompleted: false,
      certificate: null,
      xpDelta: 0
    };
  }

  const progressPercent = totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 10_000) / 100 : 0;
  if (!meets || enrollment.status === "SUSPENDED") {
    await tx.enrollment.update({
      where: { id: enrollment.id },
      data: { progressPercent, ...seen }
    });
    return { progressPercent, completedAt: null, newlyCompleted: false, certificate: null, xpDelta: 0 };
  }

  const scorePercent =
    best.size > 0 ? Math.round(([...best.values()].reduce((sum, value) => sum + value, 0) / best.size) * 100) / 100 : null;

  // Solo una petición puede hacer este cambio: si dos llegan juntas, la segunda no
  // encuentra la fila abierta y se va sin repetir constancia ni avisos.
  const { count } = await tx.enrollment.updateMany({
    where: { id: enrollment.id, status: { in: ["ACTIVE", "EXPIRED"] } },
    data: {
      status: "COMPLETED",
      progressPercent: 100,
      completedAt: input.now,
      accreditedAt: input.now,
      accreditedUntil: validUntil(input.now, enrollment.course.certificateValidityMonths),
      scorePercent,
      reinforcementPending: false,
      ...seen
    }
  });
  if (count === 0) {
    return { progressPercent: 100, completedAt: input.now, newlyCompleted: false, certificate: null, xpDelta: 0 };
  }

  // La de quien imparte no sale sola, porque la firmaría esa misma persona: queda por emitir y la revisa alguien más.
  const signsOwn = (enrollment.trainedById ?? enrollment.course.teacherId) === input.userId;
  const issued = enrollment.course.certificateEnabled && !signsOwn
    ? await issueCertificate(tx, { userId: input.userId, courseId: input.courseId, issuedById: null, now: input.now })
    : null;
  const certificate = issued && issued.outcome !== "REVOKED_BEFORE" ? issued.certificate : null;

  await courseAccredited(tx, {
    userId: input.userId,
    courseId: input.courseId,
    courseTitle: enrollment.course.title,
    scorePercent,
    certificate,
    now: input.now
  });

  await awardCourseBadges(tx, {
    userId: input.userId,
    courseId: input.courseId,
    kind: enrollment.course.kind,
    accredited: await tx.enrollment.count({ where: { userId: input.userId, status: "COMPLETED" } }),
    now: input.now
  });

  return {
    progressPercent: 100,
    completedAt: input.now,
    newlyCompleted: true,
    certificate: certificate ? { id: certificate.id, folio: certificate.folio } : null,
    xpDelta: issued && issued.outcome !== "REVOKED_BEFORE" ? issued.xpDelta : 0
  };
}

/** Acreditar a alguien pide unas veinte consultas: con más gente, una transacción se pasa del tiempo límite. */
const PEOPLE_PER_ROUND = 200;

/**
 * Vuelve a calcular a quienes siguen abiertos en un curso. Hace falta cuando se quita
 * una clase o un examen: alguien que ya cumplió con lo demás no tendría cómo terminar.
 *
 * Si no caben todos, regresa desde dónde seguir (`after`) en otra transacción.
 */
export async function refreshCourse(
  tx: Db,
  input: { courseId: string; now: Date; after?: string | null }
): Promise<string | null> {
  const { courseId, now, after } = input;
  const open = await tx.enrollment.findMany({
    where: { courseId, status: { in: ["ACTIVE", "EXPIRED"] }, progressPercent: { gt: 0 }, ...(after ? { id: { gt: after } } : {}) },
    orderBy: { id: "asc" },
    take: PEOPLE_PER_ROUND,
    select: { id: true, userId: true }
  });
  for (const { userId } of open) {
    await refreshProgress(tx, { userId, courseId, now, activity: false });
  }
  return open.length === PEOPLE_PER_ROUND ? open.at(-1)!.id : null;
}
