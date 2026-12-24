/**
 * Cómo evalúan a cada instructor, pregunta por pregunta y mes por mes. Nunca dice quién
 * contestó. Lo que tiene pocas respuestas se queda sin número, para que nadie lo adivine.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { SurveyQuestion, SurveySummary } from "../contract.js";
import { groupBy } from "./client-report-facts.js";
import { getSettings } from "./settings.js";
import { localDayKey } from "./time.js";
import { topicPercent } from "./topics.js";
import { personRef, personSelect } from "./views.js";

const MAX_COMMENTS = 100;

const answeredSelect = {
  createdAt: true,
  instructor: { select: personSelect },
  answers: { select: { questionId: true, value: true, text: true } }
} satisfies Prisma.SurveyResponseSelect;
type Answered = Prisma.SurveyResponseGetPayload<{ select: typeof answeredSelect }>;
type Question = Omit<SurveyQuestion, "active">;

export async function surveySummaries(where: Prisma.SurveyResponseWhereInput): Promise<SurveySummary[]> {
  const prisma = getPrisma();
  const [{ surveys }, responses, questions] = await Promise.all([
    getSettings(),
    prisma.surveyResponse.findMany({
      // Quien prefirió no contestar queda registrado, pero no es una respuesta.
      where: { AND: [where, { instructorId: { not: null }, answers: { some: {} } }] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: answeredSelect
    }),
    prisma.surveyQuestion.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, prompt: true, kind: true } })
  ]);
  return [...groupBy(responses, (response) => response.instructor!.id).values()]
    .map((list) => summarize(list, questions, surveys.minResponses))
    .sort((a, b) => a.instructor.name.localeCompare(b.instructor.name, "es"));
}

function summarize(responses: Answered[], questions: Question[], minimum: number): SurveySummary {
  const instructor = personRef(responses[0]!.instructor!);
  if (responses.length < minimum) {
    return { instructor, responses: responses.length, hidden: true, average: null, questions: [], byMonth: [] };
  }
  const ratings = new Set(questions.filter((question) => question.kind === "RATING").map((question) => question.id));
  const rated = responses
    .map(({ createdAt, answers }) => ({
      month: localDayKey(createdAt).slice(0, 7),
      values: answers.flatMap((answer) => (ratings.has(answer.questionId) ? (answer.value ?? []) : []))
    }))
    .filter((response) => response.values.length > 0);
  /** Promedio de unas respuestas, o nada si son pocas. */
  const averageOf = (list: typeof rated) => (list.length < minimum ? null : average(list.flatMap((response) => response.values)));
  return {
    instructor,
    responses: responses.length,
    hidden: false,
    average: averageOf(rated),
    questions: questions.flatMap((question) => questionResult(question, responses, minimum)),
    byMonth: [...groupBy(rated, (response) => response.month)]
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([month, list]) => {
        const value = averageOf(list);
        return value === null ? [] : [{ month, average: value, responses: list.length }];
      })
  };
}

const average = (values: number[]) => Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;

/** Nada si a nadie le tocó esa pregunta. Como van rotando, cada una junta sus respuestas por separado. */
function questionResult(question: Question, responses: Answered[], minimum: number): SurveySummary["questions"] {
  const answers = responses.flatMap((response) => response.answers.filter((answer) => answer.questionId === question.id));
  if (answers.length === 0) {
    return [];
  }
  const values = answers.flatMap((answer) => answer.value ?? []);
  const enough = values.length >= minimum;
  return [
    {
      ...question,
      average: question.kind === "RATING" && enough ? average(values) : null,
      yesPercent: question.kind === "YES_NO" && enough ? topicPercent(values.filter((value) => value === 1).length, values.length) : null,
      // Por orden alfabético: así no se sabe cuál llegó primero ni cuál es de hoy.
      comments: answers
        .flatMap((answer) => answer.text ?? [])
        .slice(0, MAX_COMMENTS)
        .sort((a, b) => a.localeCompare(b, "es"))
    }
  ];
}
