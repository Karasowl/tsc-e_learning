/**
 * El resultado de un intento ya calificado. Siempre se lee de la base: entregar dos veces,
 * recargar la pantalla o abrirlo desde un aviso dice lo mismo.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { ExamResult, FeedbackMode, ResultQuestion } from "../contract.js";
import { reviewAttempt, type ReviewedQuestion } from "./attempt-review.js";
import { voidedError } from "./exam-attempt.js";
import { detectAscension } from "./gamification.js";
import { conflict } from "./http.js";
import { examCard } from "./learner-state.js";
import { feedbackOf } from "./quiz-rules.js";
import { normalizePassingPercent } from "./rules-snapshot.js";
import { surveyFor } from "./survey-form.js";
import { readTopics } from "./topics.js";
import { attemptStatus, courseRef, courseSelect, iso, numberOrNull, personRef, personSelect } from "./views.js";

/** Cuánto dura la celebración: quien vuelve otro día a su resultado no acaba de ganar nada. */
const JUST_WON_MS = 10 * 60_000;

const resultSelect = {
  userId: true,
  quizId: true,
  status: true,
  cycle: true,
  preview: true,
  startedAt: true,
  submittedAt: true,
  scorePercent: true,
  passingPercent: true,
  totalQuestions: true,
  totalAnsweredQuestions: true,
  timedOut: true,
  topicScores: true,
  user: { select: personSelect },
  quiz: { select: { title: true, feedbackMode: true, passingScorePercent: true, courseId: true, course: { select: courseSelect } } },
  answers: { take: 1, select: { gradedAt: true } }
} satisfies Prisma.QuizAttemptSelect;

/** `mine`: lo pide la persona que lo presentó. */
export async function examResult(attemptId: string, mine: boolean, now: Date): Promise<ExamResult> {
  const prisma = getPrisma();
  const attempt = await prisma.quizAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: resultSelect });
  if (attempt.status === "VOIDED") {
    throw voidedError();
  }
  if (attempt.status === "IN_PROGRESS") {
    throw conflict("Este examen sigue abierto. El resultado sale al entregarlo.", "IN_PROGRESS");
  }

  const { userId, quizId, cycle, preview, quiz } = attempt;
  const { courseId } = quiz;
  const passingPercent = numberOrNull(attempt.passingPercent) ?? normalizePassingPercent(numberOrNull(quiz.passingScorePercent));
  const passed = attemptStatus(attempt, passingPercent) === "PASSED";
  const [review, card, enrollment, certificate, won, survey] = await Promise.all([
    reviewAttempt(attemptId),
    examCard(prisma, { userId, quizId, preview }),
    prisma.enrollment.findUnique({
      where: { userId_courseId: { userId, courseId } },
      select: { status: true, cycle: true, completedAt: true }
    }),
    passed && !preview
      ? prisma.certificate.findFirst({
          where: { userId, courseId, cycle, status: "ISSUED" },
          orderBy: { issuedAt: "desc" },
          select: { id: true, folio: true }
        })
      : null,
    mine && !preview ? justWon(userId, attempt.answers[0]?.gradedAt ?? null, now) : NOTHING,
    mine ? surveyFor(attemptId, now) : null
  ]);

  const submittedAt = attempt.submittedAt ?? attempt.startedAt;
  const everything = !mine || preview;
  // Mientras lo pueda volver a presentar, la respuesta correcta le regalaría el siguiente
  // intento. También si está cerrado: alguien se lo puede volver a abrir.
  const settled = card?.state === "PASSED" || enrollment?.status === "COMPLETED";
  return {
    attemptId,
    quizId,
    quizTitle: quiz.title,
    course: courseRef(quiz.course),
    passed,
    scorePercent: numberOrNull(attempt.scorePercent) ?? 0,
    passingPercent,
    correct: review.filter((question) => question.correct).length,
    total: attempt.totalQuestions ?? review.length,
    answered: attempt.totalAnsweredQuestions ?? review.filter((question) => question.answered).length,
    timedOut: attempt.timedOut || attempt.status === "EXPIRED",
    submittedAt: iso(submittedAt),
    durationSec: Math.max(0, Math.round((submittedAt.getTime() - attempt.startedAt.getTime()) / 1000)),
    topics: readTopics(attempt.topicScores),
    questions: everything
      ? shownQuestions(review, "FULL", true)
      : shownQuestions(review, feedbackOf(quiz.feedbackMode), settled),
    state: card?.state ?? "UNAVAILABLE",
    stateText: card?.stateText ?? "Este examen ya no está disponible.",
    attemptsLeft: card?.attemptsLeft ?? null,
    courseCompleted:
      passed && !preview && (certificate !== null || (enrollment?.cycle === cycle && enrollment.completedAt !== null)),
    certificate,
    ...won,
    survey: survey?.form ?? null,
    person: personRef(attempt.user),
    preview
  };
}

function shownQuestions(review: ReviewedQuestion[], mode: FeedbackMode, withAnswers: boolean): ResultQuestion[] | null {
  if (mode === "TOPICS") {
    return null;
  }
  const full = mode === "FULL" && withAnswers;
  return review.map(({ id, prompt, topic, correct, given, expected, explanation }) => ({
    id,
    prompt,
    topic,
    correct,
    given,
    expected: full ? expected : null,
    explanation: full ? explanation : null
  }));
}

const NOTHING = { xpDelta: 0, ascendedTo: null };

/** Puntos que ganó con esta calificación. Se guardan con la misma hora, así que no hay que recordarlos aparte. */
async function justWon(userId: string, gradedAt: Date | null, now: Date): Promise<{ xpDelta: number; ascendedTo: string | null }> {
  if (!gradedAt || now.getTime() - gradedAt.getTime() > JUST_WON_MS) {
    return NOTHING;
  }
  const points = async (occurredAt: Date | { lte: Date }) => {
    const { _sum } = await getPrisma().achievementEvent.aggregate({ where: { userId, occurredAt }, _sum: { points: true } });
    return _sum.points ?? 0;
  };
  const [xpDelta, total] = await Promise.all([points(gradedAt), points({ lte: gradedAt })]);
  const { ascended, rankName } = detectAscension(total - xpDelta, total);
  return { xpDelta, ascendedTo: ascended ? rankName : null };
}
