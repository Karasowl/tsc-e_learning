/**
 * Las preguntas que a veces salen al terminar un examen, para evaluar a quien impartió el
 * curso. Se puede no contestar y no cuentan para la calificación.
 *
 * Con la respuesta se guarda de quién es solo para no preguntarle de más. Ninguna pantalla,
 * reporte ni bitácora lo dice, y así tiene que seguir.
 */
import { createHmac } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { z } from "zod";
import type { SurveyForm } from "../contract.js";
import { getConfig } from "./config.js";
import { badRequest, conflict, notFound } from "./http.js";
import { transaction, type Db } from "./notify.js";
import { getSettings } from "./settings.js";

const DAY_MS = 86_400_000;
/** Al revisar un resultado de hace tiempo ya no se pregunta. */
const ASK_WITHIN_DAYS = 7;

export const surveyQuestionSelect = { id: true, prompt: true, kind: true, active: true } satisfies Prisma.SurveyQuestionSelect;

export const surveyInput = z.object({
  attemptId: z.string().min(1).max(60),
  answers: z
    .array(
      z.object({
        questionId: z.string().max(60),
        value: z.number().int().optional(),
        text: z.string().trim().max(1000).optional()
      })
    )
    .max(20)
});

/** Si le toca y cuáles preguntas. Se decide con el intento: al recargar la pantalla sale lo mismo. */
export async function surveyFor(
  attemptId: string,
  now: Date,
  prisma: Db = getPrisma()
): Promise<{ courseId: string; instructorId: string; form: SurveyForm } | null> {
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const [{ surveys }, attempt] = await Promise.all([
    getSettings(),
    prisma.quizAttempt.findUniqueOrThrow({
      where: { id: attemptId },
      select: {
        userId: true,
        status: true,
        preview: true,
        submittedAt: true,
        surveyResponse: { select: { id: true } },
        quiz: { select: { course: { select: { id: true, surveyMode: true, teacher: { select: { id: true, displayName: true } } } } } }
      }
    })
  ]);
  const { course } = attempt.quiz;
  const { teacher } = course;
  // Con clave: el identificador del intento lo ve el personal, y sin ella sabría a quién se le preguntó y qué.
  const digest = createHmac("sha256", getConfig().sealSecret).update(`encuesta:${attemptId}`).digest();
  const skipped = course.surveyMode === "NEVER" || (course.surveyMode === "SOMETIMES" && digest.readUInt32BE(0) % 2 === 1);
  const finished = attempt.status === "PASSED" || attempt.status === "FAILED";
  if (!surveys.enabled || skipped || attempt.preview || !finished || attempt.surveyResponse) {
    return null;
  }
  if (!teacher || teacher.id === attempt.userId || !attempt.submittedAt || attempt.submittedAt < daysAgo(ASK_WITHIN_DAYS)) {
    return null;
  }

  const [recent, active] = await Promise.all([
    prisma.surveyResponse.count({ where: { userId: attempt.userId, createdAt: { gt: daysAgo(surveys.everyDays) } } }),
    prisma.surveyQuestion.findMany({
      where: { active: true },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      select: surveyQuestionSelect
    })
  ]);
  if (recent > 0 || active.length === 0) {
    return null;
  }
  // Unas a unos y otras a otros: entre todos las contestan todas.
  const start = digest.readUInt32BE(4) % active.length;
  const questions = [...active.slice(start), ...active.slice(0, start)].slice(0, surveys.questionsPerSurvey);
  return { courseId: course.id, instructorId: teacher.id, form: { attemptId, instructorName: teacher.displayName, questions } };
}

/** Guarda lo que contestó, o que prefirió no contestar. Repetirlo no cambia nada. */
export async function saveSurvey(userId: string, input: z.output<typeof surveyInput>, now: Date): Promise<void> {
  const { attemptId } = input;
  const prisma = getPrisma();
  const attempt = await prisma.quizAttempt.findFirst({
    where: { id: attemptId, userId },
    select: { surveyResponse: { select: { id: true } } }
  });
  if (!attempt) {
    throw notFound("No encontramos ese examen.");
  }
  if (attempt.surveyResponse) {
    return;
  }
  const survey = await surveyFor(attemptId, now);
  if (!survey) {
    throw conflict("Esta evaluación ya se cerró. Gracias de todos modos.", "SURVEY_CLOSED");
  }
  // Solo cuentan las que se le ofrecieron.
  const answers = validAnswers(new Map(survey.form.questions.map((question) => [question.id, question.kind])), input.answers);

  await transaction(async (tx) => {
    // Dos exámenes entregados a la vez no se saltan la espera entre una evaluación y otra.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`encuesta:${userId}`}, 0))`;
    if (!(await surveyFor(attemptId, now, tx))) {
      return;
    }
    const [response] = await tx.surveyResponse.createManyAndReturn({
      data: [{ attemptId, userId, courseId: survey.courseId, instructorId: survey.instructorId, createdAt: now }],
      skipDuplicates: true,
      select: { id: true }
    });
    // Sin renglón nuevo, la guardó otro toque.
    if (response) {
      await tx.surveyAnswer.createMany({ data: answers.map((answer) => ({ ...answer, responseId: response.id })) });
    }
  });
}

const LIMITS = { RATING: [1, 5], YES_NO: [0, 1] } as const;

/** Lo que dejó en blanco no se guarda, ni lo de una pregunta que quitaron mientras contestaba. */
function validAnswers(kinds: Map<string, "RATING" | "YES_NO" | "TEXT">, given: z.output<typeof surveyInput>["answers"]) {
  const answers = new Map<string, { questionId: string; value: number | null; text: string | null }>();
  given.forEach(({ questionId, value, text }, index) => {
    const kind = kinds.get(questionId);
    if (kind === "TEXT" && text) {
      answers.set(questionId, { questionId, value: null, text });
    } else if (kind && kind !== "TEXT" && value !== undefined) {
      const [min, max] = LIMITS[kind];
      if (value < min || value > max) {
        throw badRequest("Revisa tus respuestas.", { [`answers.${index}.value`]: "Elige una de las opciones." });
      }
      answers.set(questionId, { questionId, value, text: null });
    }
  });
  return [...answers.values()];
}
