/**
 * Qué tiene abierto y qué tiene cerrado una persona, con la razón dicha en una frase. Lo
 * usan la lista de cursos, la pantalla previa del examen, el arranque del examen y su
 * resultado, para que nunca digan cosas distintas.
 */
import type { EnrollmentStatus } from "@prisma/client";
import type { ExamCard, ExamState } from "../contract.js";
import { computeCourseLock, computeExamLocked, type CourseLock } from "./gating.js";
import type { Db } from "./notify.js";
import { normalizePassingPercent } from "./rules-snapshot.js";
import { percentText, sentence } from "./text.js";
import { formatDateTime } from "./time.js";
import { attemptStatus, numberOrNull } from "./views.js";

const OPEN: CourseLock = { locked: false, lockReason: null };

/**
 * Cursos que piden otro antes. Cuenta haberlo acreditado alguna vez, aunque ya haya
 * vencido. Los que no piden nada también vienen, abiertos.
 */
export async function courseLocks(
  client: Db,
  input: { userId: string; courseIds: string[] }
): Promise<Map<string, CourseLock>> {
  const prerequisites = await client.coursePrerequisite.findMany({
    // Uno archivado ya nadie lo puede tomar: pedirlo dejaría a la gente atorada.
    where: { courseId: { in: input.courseIds }, requires: { status: { not: "ARCHIVED" } } },
    orderBy: { createdAt: "asc" },
    select: { courseId: true, requiresId: true, requires: { select: { title: true } } }
  });
  const accredited =
    prerequisites.length === 0
      ? []
      : await client.enrollment.findMany({
          where: {
            userId: input.userId,
            courseId: { in: prerequisites.map((item) => item.requiresId) },
            OR: [{ accreditedAt: { not: null } }, { status: "COMPLETED" }]
          },
          select: { courseId: true }
        });
  const done = new Set(accredited.map((item) => item.courseId));
  return new Map(
    input.courseIds.map((courseId) => [
      courseId,
      computeCourseLock(
        prerequisites
          .filter((item) => item.courseId === courseId)
          .map((item) => ({ requiresId: item.requiresId, requiresTitle: item.requires.title })),
        done
      )
    ])
  );
}

export type ExamFacts = {
  /** Null: no tiene asignado el curso. */
  enrollment: { status: EnrollmentStatus; trainedAt: Date | null } | null;
  coursePublished: boolean;
  requiresSession: boolean;
  lock: CourseLock;
  lessonsTotal: number;
  lessonsDone: number;
  questions: number;
  timed: boolean;
  lockOnFail: boolean;
  maxAttempts: number | null;
  /** Intentos de esta vuelta, con el que esté abierto. */
  used: number;
  open: boolean;
  /** Mejor calificación aprobatoria de esta vuelta. */
  passedWith: number | null;
  /** Veces que alguien le abrió otro intento en esta vuelta. */
  released: number;
  /** Espera refuerzo. */
  pending: { scheduledFor: Date | null } | null;
};

/** En qué está el examen para esa persona, por qué y cuántos intentos le quedan. */
export function examState(facts: ExamFacts): { state: ExamState; stateText: string; attemptsLeft: number | null } {
  const { enrollment } = facts;
  // Si al reprobar se cierra, cada intento es uno solo: el siguiente llega con el refuerzo.
  const limit = facts.lockOnFail ? null : facts.maxAttempts;
  const left = limit === null ? null : Math.max(0, limit + facts.released - facts.used);
  const say = (state: ExamState, stateText: string, attemptsLeft = left) => ({ state, stateText, attemptsLeft });

  // Lo que ya empezó se puede terminar, pase lo que pase con el curso.
  if (facts.open) {
    return say(
      "IN_PROGRESS",
      facts.timed ? "Lo tienes empezado y el tiempo sigue corriendo." : "Lo tienes empezado. Sigue donde te quedaste."
    );
  }
  if (!enrollment) {
    return say("UNAVAILABLE", "No tienes asignado este curso.");
  }
  if (facts.passedWith !== null) {
    return say("PASSED", `Aprobado con ${percentText(facts.passedWith)}.`);
  }
  if (enrollment.status === "SUSPENDED") {
    return say("PAUSED", "Tu curso está en pausa. Pregúntale a tu supervisor.");
  }
  if (enrollment.status === "COMPLETED") {
    return say("UNAVAILABLE", "Ya acreditaste este curso. No necesitas presentar este examen.");
  }
  if (!facts.coursePublished) {
    return say("UNAVAILABLE", "Este curso no está disponible por ahora. Pregúntale a tu supervisor.");
  }
  if (facts.questions === 0) {
    return say("UNAVAILABLE", "Este examen todavía no tiene preguntas. Avísale a tu supervisor.");
  }
  if (facts.pending) {
    return say(
      "REINFORCEMENT",
      facts.pending.scheduledFor
        ? sentence(`Cerrado hasta tu refuerzo, programado para el ${formatDateTime(facts.pending.scheduledFor)}`)
        : "Cerrado hasta que te refuercen los temas que fallaste. Tu supervisor te va a buscar.",
      0
    );
  }
  if (facts.lock.locked) {
    return say("LOCKED_COURSE", facts.lock.lockReason ?? "Primero termina otro curso.");
  }
  if (computeExamLocked(facts.lessonsTotal, facts.lessonsDone)) {
    const missing = facts.lessonsTotal - facts.lessonsDone;
    return say(
      "LOCKED_LESSONS",
      `Se abre al terminar ${missing === 1 ? "la clase que te falta" : `las ${missing} clases que te faltan`}.`
    );
  }
  if (facts.requiresSession && enrollment.trainedAt === null) {
    return say("LOCKED_SESSION", "Se abre cuando tomes la capacitación en sitio y tu supervisor la registre.");
  }
  if (left === 0) {
    return say(
      "NO_ATTEMPTS",
      `Ya usaste ${facts.used === 1 ? "tu único intento" : `tus ${facts.used} intentos`}. Pídele a tu supervisor que te abra otro.`
    );
  }
  const ready = "Preséntalo cuando te sientas listo.";
  if (facts.lockOnFail) {
    return say("READY", ready, 1);
  }
  return say("READY", left === null ? ready : `${ready} ${left === 1 ? "Te queda 1 intento." : `Te quedan ${left} intentos.`}`);
}

/**
 * Los exámenes de esos cursos tal como le tocan a esa persona, agrupados por curso.
 *
 * `preview` es para quien arma o administra el curso y no está inscrito: ve también los
 * borradores y todo está abierto, porque nada de lo que haga cuenta.
 *
 * Un intento al que ya se le acabó el tiempo sigue saliendo como abierto hasta que se
 * cierra. Antes de llamar, `closeExpiredAttempts(now, userId)`.
 */
export async function examCards(
  client: Db,
  input: { userId: string; courseIds: string[]; preview?: boolean }
): Promise<Map<string, ExamCard[]>> {
  const { userId, courseIds, preview = false } = input;
  const result = new Map<string, ExamCard[]>(courseIds.map((courseId) => [courseId, []]));
  const quizzes = await client.quiz.findMany({
    where: { courseId: { in: courseIds }, status: preview ? { in: ["DRAFT", "PUBLISHED"] } : "PUBLISHED" },
    orderBy: [{ position: "asc" }, { title: "asc" }, { id: "asc" }],
    select: {
      id: true,
      courseId: true,
      title: true,
      status: true,
      timeLimitSec: true,
      passingScorePercent: true,
      maxAttempts: true,
      lockOnFail: true,
      questionsPerAttempt: true,
      _count: { select: { questions: { where: { archivedAt: null } } } },
      course: { select: { status: true, requiresSession: true, _count: { select: { lessons: true } } } }
    }
  });
  if (quizzes.length === 0) {
    return result;
  }
  const quizIds = quizzes.map((quiz) => quiz.id);
  const [enrollments, locks, lessons, attempts, reinforcements] = await Promise.all([
    client.enrollment.findMany({
      where: { userId, courseId: { in: courseIds } },
      select: { courseId: true, status: true, trainedAt: true, cycle: true }
    }),
    preview ? new Map<string, CourseLock>() : courseLocks(client, { userId, courseIds }),
    client.lessonProgress.findMany({
      where: { userId, completedAt: { not: null }, lesson: { courseId: { in: courseIds } } },
      select: { lesson: { select: { courseId: true } } }
    }),
    client.quizAttempt.findMany({
      where: { userId, quizId: { in: quizIds }, status: { not: "VOIDED" }, preview },
      orderBy: { startedAt: "asc" },
      select: { id: true, quizId: true, cycle: true, status: true, scorePercent: true, passingPercent: true }
    }),
    client.reinforcement.findMany({
      where: { userId, quizId: { in: quizIds }, status: { in: ["PENDING", "RELEASED"] } },
      orderBy: { createdAt: "asc" },
      select: { quizId: true, cycle: true, status: true, scheduledFor: true }
    })
  ]);

  for (const quiz of quizzes) {
    const enrollment = enrollments.find((item) => item.courseId === quiz.courseId) ?? null;
    const cycle = enrollment?.cycle ?? 1;
    const passingPercent = normalizePassingPercent(numberOrNull(quiz.passingScorePercent));
    const mine = attempts
      .filter((item) => item.quizId === quiz.id && (preview || item.cycle === cycle))
      .map((item) => {
        const minimum = numberOrNull(item.passingPercent) ?? passingPercent;
        return { id: item.id, status: attemptStatus(item, minimum), score: numberOrNull(item.scorePercent) };
      });
    const open = mine.find((item) => item.status === "IN_PROGRESS") ?? null;
    const finished = mine.filter((item) => item.status !== "IN_PROGRESS");
    const passed = finished.filter((item) => item.status === "PASSED").map((item) => item.score ?? passingPercent);
    const cases = reinforcements.filter((item) => item.quizId === quiz.id && item.cycle === cycle);
    const available = quiz._count.questions;
    const questions = quiz.questionsPerAttempt ? Math.min(quiz.questionsPerAttempt, available) : available;

    const status = preview
      ? previewState(quiz.status === "DRAFT", questions, open !== null)
      : examState({
          enrollment,
          coursePublished: quiz.course.status === "PUBLISHED",
          requiresSession: quiz.course.requiresSession,
          lock: locks.get(quiz.courseId) ?? OPEN,
          lessonsTotal: quiz.course._count.lessons,
          lessonsDone: lessons.filter((item) => item.lesson.courseId === quiz.courseId).length,
          questions,
          // En los exámenes importados, cero quiere decir sin límite.
          timed: Boolean(quiz.timeLimitSec),
          lockOnFail: quiz.lockOnFail,
          maxAttempts: quiz.maxAttempts || null,
          used: mine.length,
          open: open !== null,
          passedWith: passed.length > 0 ? Math.max(...passed) : null,
          released: cases.filter((item) => item.status === "RELEASED").length,
          pending: cases.find((item) => item.status === "PENDING") ?? null
        });

    const scores = finished.map((item) => item.score).filter((score): score is number => score !== null);
    result.get(quiz.courseId)!.push({
      id: quiz.id,
      title: quiz.title,
      ...status,
      questions,
      minutes: quiz.timeLimitSec ? quiz.timeLimitSec / 60 : null,
      passingPercent,
      attemptsUsed: mine.length,
      bestScore: scores.length > 0 ? Math.max(...scores) : null,
      lastAttemptId: finished.at(-1)?.id ?? null,
      openAttemptId: open?.id ?? null
    });
  }
  return result;
}

function previewState(draft: boolean, questions: number, open: boolean): ReturnType<typeof examState> {
  if (questions === 0) {
    return { state: "UNAVAILABLE", stateText: "Todavía no tiene preguntas.", attemptsLeft: null };
  }
  return {
    state: open ? "IN_PROGRESS" : "READY",
    stateText: draft
      ? "Borrador: los colaboradores todavía no lo ven. Puedes probarlo y no cuenta."
      : "Vista previa: puedes probarlo y no cuenta.",
    attemptsLeft: null
  };
}

/** Un solo examen, o null si no existe o no está publicado. */
export async function examCard(
  client: Db,
  input: { userId: string; quizId: string; preview?: boolean }
): Promise<ExamCard | null> {
  const quiz = await client.quiz.findUnique({ where: { id: input.quizId }, select: { courseId: true } });
  if (!quiz) {
    return null;
  }
  const cards = await examCards(client, {
    userId: input.userId,
    courseIds: [quiz.courseId],
    ...(input.preview === undefined ? {} : { preview: input.preview })
  });
  return cards.get(quiz.courseId)?.find((card) => card.id === input.quizId) ?? null;
}
