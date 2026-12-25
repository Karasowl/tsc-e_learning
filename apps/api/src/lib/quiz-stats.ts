/**
 * Cómo le va a la gente en un examen: cuántos aprueban, qué preguntas fallan más y qué temas
 * hay que reforzar. Cuenta los intentos entregados, sin pruebas ni anulados.
 */
import { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { QuizStats } from "../contract.js";
import { importedOptionIds, readGiven, wasCorrect } from "./attempt-review.js";
import type { AuthContext } from "./auth.js";
import { isAnswered } from "./grading.js";
import { notFound } from "./http.js";
import { withoutTags } from "./rich-text.js";
import { normalizePassingPercent } from "./rules-snapshot.js";
import { canSeeCourseResults } from "./scope.js";
import { mergeTopics, topicPercent } from "./topics.js";
import { numberOrNull } from "./views.js";

const COUNTED = Prisma.sql`NOT attempt.preview AND attempt.status IN ('PASSED', 'FAILED', 'SUBMITTED', 'EXPIRED')`;

export async function quizStats(auth: AuthContext, quizId: string): Promise<QuizStats> {
  const quiz = await getPrisma().quiz.findUnique({
    where: { id: quizId },
    select: {
      passingScorePercent: true,
      course: { select: { teacherId: true } },
      questions: {
        where: { archivedAt: null },
        select: {
          id: true,
          type: true,
          prompt: true,
          topic: true,
          options: { orderBy: { position: "asc" }, select: { id: true, sourceId: true, label: true, isCorrect: true } }
        }
      }
    }
  });
  if (!quiz || !canSeeCourseResults(auth, quiz.course)) {
    throw notFound("No encontramos ese examen.");
  }
  const [totals, answers] = await Promise.all([
    countAttempts(quizId, normalizePassingPercent(numberOrNull(quiz.passingScorePercent))),
    countAnswers(quizId)
  ]);

  const sourceIds = importedOptionIds(quiz.questions);
  const results = new Map(quiz.questions.map((question) => [question.id, { answered: 0, correct: 0, chosen: new Map<string, number>() }]));
  for (const { questionId, times, ...answer } of answers) {
    const result = results.get(questionId);
    const given = readGiven(answer.response, sourceIds);
    // En blanco suele ser que no le alcanzó el tiempo, y no dice nada de la pregunta.
    if (!result || !isAnswered(given)) {
      continue;
    }
    result.answered += times;
    result.correct += wasCorrect(answer) ? times : 0;
    for (const optionId of new Set(given.selectedOptionIds)) {
      result.chosen.set(optionId, (result.chosen.get(optionId) ?? 0) + times);
    }
  }

  const questions = quiz.questions.flatMap((question) => {
    const { answered, correct, chosen } = results.get(question.id)!;
    const choice = question.type === "SINGLE_CHOICE" || question.type === "MULTIPLE_CHOICE" || question.type === "TRUE_FALSE";
    return answered === 0
      ? []
      : {
          id: question.id,
          prompt: withoutTags(question.prompt),
          topic: question.topic,
          answered,
          correct,
          correctPercent: topicPercent(correct, answered),
          options: (choice ? question.options : []).map(({ id, label, isCorrect }) => ({
            label: withoutTags(label),
            correct: isCorrect,
            percent: topicPercent(chosen.get(id) ?? 0, answered)
          }))
        };
  });
  return {
    ...totals,
    questions: questions
      .map(({ correct: _, ...question }) => question)
      .sort((a, b) => a.correctPercent - b.correctPercent || b.answered - a.answered || a.id.localeCompare(b.id)),
    topics: mergeTopics([
      questions.flatMap(({ topic, correct, answered }) => (topic?.trim() ? { topic, correct, total: answered, percent: 0 } : []))
    ])
  };
}

/** Quien lo dejó abierto y volvió otro día no dice cuánto se tarda la gente. */
const LONGEST = "4 hours";

async function countAttempts(quizId: string, passingPercent: number) {
  const [row] = await getPrisma().$queryRaw<
    Array<{ attempts: number; passed: number; averageScore: number | null; averageMinutes: number | null }>
  >`
    SELECT
      count(*)::int AS attempts,
      (count(*) FILTER (WHERE status = 'PASSED'
        OR (status = 'SUBMITTED' AND "scorePercent" >= coalesce("passingPercent", ${passingPercent}))))::int AS passed,
      (floor(avg("scorePercent") * 10) / 10)::float AS "averageScore",
      round(avg(extract(epoch FROM "submittedAt" - "startedAt") / 60)
        FILTER (WHERE "submittedAt" - "startedAt" BETWEEN interval '0' AND ${LONGEST}::interval), 1)::float AS "averageMinutes"
    FROM "QuizAttempt" AS attempt
    WHERE attempt."quizId" = ${quizId} AND ${COUNTED}`;
  return row!;
}

/**
 * Las respuestas iguales vienen juntas, con cuántas veces se dieron: hay exámenes con miles de
 * intentos. Aciertos y errores son los de aquel día.
 */
function countAnswers(quizId: string): Promise<Array<{ questionId: string; response: unknown; score: number; times: number }>> {
  return getPrisma().$queryRaw`
    SELECT
      answer."questionId",
      jsonb_build_object(
        'givenAnswer', answer.response->'givenAnswer',
        'selectedOptionIds', answer.response->'selectedOptionIds',
        'text', answer.response->'text',
        'texts', answer.response->'texts',
        'matches', answer.response->'matches',
        'isCorrect', answer.response->'isCorrect'
      ) AS response,
      coalesce(answer.score, 0)::float AS score,
      count(*)::int AS times
    FROM "QuizAnswer" AS answer JOIN "QuizAttempt" AS attempt ON attempt.id = answer."attemptId"
    WHERE attempt."quizId" = ${quizId} AND ${COUNTED}
    GROUP BY 1, 2, 3`;
}
