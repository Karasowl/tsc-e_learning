/**
 * El cierre de un intento. El camino es uno solo, lo entregue la persona o se le acabe el
 * tiempo con el teléfono apagado, para que valga lo mismo en los dos casos.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { refreshProgress } from "./completion.js";
import { examGraded, weakTopics, type TopicScore } from "./events.js";
import { loadSeal, readAnswers, readDraft, type AnswersInput } from "./exam-seal.js";
import { awardExamBadges } from "./gamification.js";
import { gradeQuizSubmission } from "./grading.js";
import { holdEnrollment } from "./hold-enrollment.js";
import { transaction, type Db } from "./notify.js";
import { openReinforcement } from "./reinforcement.js";
import { snapshotGradingQuestions } from "./rules-snapshot.js";
import { moveStreak } from "./streak.js";
import { topicScores } from "./topics.js";

/** Lo que puede tardar en llegar la última respuesta con mala señal. */
const GRACE_MS = 10_000;
/** Un examen sin reloj que nadie toca en este tiempo ya no se va a terminar. */
const ABANDONED_MS = 7 * 86_400_000;
/** Los que falten salen en la vuelta siguiente, medio minuto después. */
const PER_ROUND = 200;

/** Se acabó el tiempo, con todo y los segundos de gracia. */
export const isOver = (dueAt: Date | null, now: Date): boolean =>
  dueAt !== null && now.getTime() > dueAt.getTime() + GRACE_MS;

const closingSelect = {
  id: true,
  userId: true,
  quizId: true,
  cycle: true,
  preview: true,
  dueAt: true,
  draftAnswers: true,
  leftCount: true,
  totalQuestions: true,
  rulesSnapshot: true,
  quiz: { select: { title: true, status: true, lockOnFail: true, courseId: true, course: { select: { title: true } } } }
} satisfies Prisma.QuizAttemptSelect;
type ClosingAttempt = Prisma.QuizAttemptGetPayload<{ select: typeof closingSelect }>;

/** Lo que manda el teléfono: lo contestado y cuántas veces se salió de la pantalla. */
export type AnswerSheet = { answers: AnswersInput; leftCount: number };

/**
 * Cierra y califica. Devuelve falso si ya estaba cerrado: de dos entregas a la vez, o de una
 * entrega y la vuelta automática, cuenta una sola.
 *
 * `handedIn` es lo que mandó la persona al entregar. Sin eso se cierra solo, con lo que haya
 * guardado.
 */
export function closeAttempt(input: { attemptId: string; handedIn?: AnswerSheet; now: Date }): Promise<boolean> {
  const { attemptId, handedIn, now } = input;
  return transaction(async (tx) => {
    const attempt = await holdAttempt(tx, attemptId);
    const stillOpen = { id: attemptId, status: "IN_PROGRESS" } satisfies Prisma.QuizAttemptWhereInput;
    const seal = await loadSeal(tx, attempt);
    if (!seal) {
      const voided = await tx.quizAttempt.updateMany({ where: stillOpen, data: { status: "VOIDED", submittedAt: now } });
      return voided.count === 1;
    }

    const sent = handedIn && !isOver(attempt.dueAt, now) ? readAnswers(attemptId, seal, handedIn.answers) : [];
    // Lo mandado va después y por eso manda sobre lo guardado.
    const grade = gradeQuizSubmission(snapshotGradingQuestions(seal), [...readDraft(attemptId, seal, attempt.draftAnswers), ...sent]);
    const passed = grade.scorePercent >= seal.passingScorePercent;
    const topics = topicScores(
      seal.questions.map((question, index) => ({ topic: question.topic, correct: grade.results[index]!.isCorrect }))
    );
    const outOfTime = attempt.dueAt !== null && now >= attempt.dueAt;
    const submittedAt = outOfTime ? attempt.dueAt! : now;

    const { count } = await tx.quizAttempt.updateMany({
      where: stillOpen,
      data: {
        status: passed ? "PASSED" : "FAILED",
        submittedAt,
        timedOut: outOfTime,
        leftCount: Math.max(attempt.leftCount, handedIn?.leftCount ?? 0),
        totalQuestions: grade.totalQuestions,
        totalAnsweredQuestions: grade.totalAnsweredQuestions,
        totalMarks: grade.totalMarks,
        earnedMarks: grade.earnedMarks,
        scorePercent: grade.scorePercent,
        topicScores: topics
      }
    });
    if (count === 0) {
      return false;
    }

    // Una pregunta que borraron a medio examen ya no tiene de dónde colgarse. Cuenta igual.
    const alive = await tx.question.findMany({
      where: { id: { in: seal.questions.map((question) => question.id) } },
      select: { id: true }
    });
    const ids = new Set(alive.map((question) => question.id));
    await tx.quizAnswer.createMany({
      data: grade.results
        .filter((result) => ids.has(result.questionId))
        .map((result) => ({ attemptId, questionId: result.questionId, response: result, score: result.score, gradedAt: now })),
      skipDuplicates: true
    });

    if (!attempt.preview) {
      await settle(tx, attempt, {
        passed,
        scorePercent: grade.scorePercent,
        passingPercent: seal.passingScorePercent,
        topics,
        submittedAt,
        handedIn: handedIn !== undefined,
        now
      });
    }
    return true;
  });
}

/**
 * Aparta el examen y después la asignación, igual que quien quita un examen, renueva o
 * libera. En otro orden, cada quien esperaría a lo que el otro ya apartó y uno fallaría.
 */
export async function holdExam(tx: Db, input: { userId: string; quizId: string; courseId: string }): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "Quiz" WHERE id = ${input.quizId} FOR KEY SHARE`;
  await holdEnrollment(tx, input.userId, input.courseId);
}

/** Con el intento apartado, la última respuesta que se le confirmó a la persona entra en la calificación. */
async function holdAttempt(tx: Db, id: string): Promise<ClosingAttempt> {
  const { userId, quizId, quiz } = await tx.quizAttempt.findUniqueOrThrow({
    where: { id },
    select: { userId: true, quizId: true, quiz: { select: { courseId: true } } }
  });
  await holdExam(tx, { userId, quizId, courseId: quiz.courseId });
  await tx.$queryRaw`SELECT 1 FROM "QuizAttempt" WHERE id = ${id} FOR UPDATE`;
  return tx.quizAttempt.findUniqueOrThrow({ where: { id }, select: closingSelect });
}

/** Lo que mueve una calificación: la racha, el avance, el refuerzo, las insignias y los avisos. */
async function settle(
  tx: Db,
  attempt: ClosingAttempt,
  grade: {
    passed: boolean;
    scorePercent: number;
    passingPercent: number;
    topics: TopicScore[];
    submittedAt: Date;
    handedIn: boolean;
    now: Date;
  }
): Promise<void> {
  const { userId, quizId, cycle, quiz } = attempt;
  const { courseId } = quiz;
  const { passed, scorePercent, passingPercent, topics, now } = grade;
  const enrollment = await tx.enrollment.findUnique({
    where: { userId_courseId: { userId, courseId } },
    select: { id: true, cycle: true, status: true }
  });
  // Le quitaron el curso o ya va en otra vuelta: queda la calificación y nada más.
  if (enrollment?.cycle !== cycle) {
    return;
  }
  await tx.enrollment.update({
    where: { id: enrollment.id },
    data: { lastScorePercent: scorePercent, lastActivityAt: grade.submittedAt }
  });
  if (grade.handedIn) {
    await moveStreak(tx, { userId, now });
  }

  // En pausa no se abre un refuerzo: ponerla en pausa cancela los que había.
  const closes = quiz.lockOnFail && quiz.status === "PUBLISHED" && (enrollment.status === "ACTIVE" || enrollment.status === "EXPIRED");
  let reinforcementId: string | null = null;
  let completedCourse = false;
  if (passed) {
    completedCourse = (await refreshProgress(tx, { userId, courseId, now, activity: false })).newlyCompleted;
    const others = await tx.quizAttempt.count({
      where: { userId, quizId, cycle, preview: false, status: { not: "VOIDED" }, id: { not: attempt.id } }
    });
    await awardExamBadges(tx, { userId, courseId, scorePercent, firstTry: others === 0, now });
  } else if (quiz.lockOnFail) {
    const id = await openReinforcement(tx, {
      userId,
      courseId,
      quizId,
      attemptId: attempt.id,
      cycle,
      topics: weakTopics(topics),
      closes,
      now
    });
    reinforcementId = closes ? id : null;
  }

  await examGraded(tx, {
    attemptId: attempt.id,
    userId,
    courseId,
    courseTitle: quiz.course.title,
    quizTitle: quiz.title,
    passed,
    scorePercent,
    passingPercent,
    topics,
    reinforcementId,
    completedCourse,
    automatic: !grade.handedIn,
    now
  });
}

/**
 * Cierra y califica los exámenes a los que se les acabó el tiempo y nadie entregó. Los que
 * no llevan reloj y se quedaron olvidados se anulan, sin contar como reprobados.
 *
 * Devuelve cuántos cerró. Sin `userId` es la vuelta automática que revisa a todos. Con
 * `userId` cierra solo los de esa persona, para que al abrir su pantalla ya vea su
 * resultado y no un examen que sigue abierto.
 */
export async function closeExpiredAttempts(now: Date, userId?: string): Promise<number> {
  const { quizAttempt } = getPrisma();
  const idleSince = new Date(now.getTime() - ABANDONED_MS);
  const open = { status: "IN_PROGRESS", ...(userId === undefined ? {} : { userId }) } satisfies Prisma.QuizAttemptWhereInput;
  const outOfTime = { ...open, dueAt: { lt: new Date(now.getTime() - GRACE_MS) } } satisfies Prisma.QuizAttemptWhereInput;
  const forgotten = {
    ...open,
    dueAt: null,
    startedAt: { lt: idleSince },
    OR: [{ draftSavedAt: null }, { draftSavedAt: { lt: idleSince } }]
  } satisfies Prisma.QuizAttemptWhereInput;

  const previews = await quizAttempt.deleteMany({ where: { preview: true, OR: [outOfTime, forgotten] } });
  const voided = await quizAttempt.updateMany({
    where: { ...forgotten, preview: false },
    data: { status: "VOIDED", submittedAt: now }
  });
  const expired = await quizAttempt.findMany({
    where: { ...outOfTime, preview: false },
    orderBy: [{ dueAt: "asc" }, { id: "asc" }],
    take: PER_ROUND,
    select: { id: true }
  });

  let closed = previews.count + voided.count;
  const problems: unknown[] = [];
  for (const { id } of expired) {
    try {
      closed += (await closeAttempt({ attemptId: id, now })) ? 1 : 0;
    } catch (error) {
      // Uno que falla no deja a los demás sin calificar.
      problems.push(error);
    }
  }
  // A quien solo abrió su pantalla no se le puede enseñar un error por esto. La vuelta
  // automática va a tropezar con el mismo, y esa sí lo deja en el registro.
  if (problems.length > 0 && userId === undefined) {
    throw new AggregateError(problems, `No se pudieron cerrar ${problems.length} exámenes vencidos.`);
  }
  return closed;
}
