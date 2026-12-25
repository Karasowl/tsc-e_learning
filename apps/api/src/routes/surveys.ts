/** Evaluación de instructores: contestarla, ver los resultados y escoger las preguntas. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Ok, SurveyQuestion, SurveySummary } from "../contract.js";
import { logAdminAction } from "../lib/audit.js";
import { authenticate, authorize, authorizeStaff, can } from "../lib/auth.js";
import { assertDayOrder, dayFilter, fromDay, toDay } from "../lib/day-range.js";
import { parse } from "../lib/http.js";
import { saveSurvey, surveyInput } from "../lib/survey-form.js";
import { saveSurveyQuestions, surveyQuestions } from "../lib/survey-questions.js";
import { surveySummaries } from "../lib/survey-summary.js";
import { fromLocal, localParts } from "../lib/time.js";

const id = z.string().min(1).max(60);

const summaryQuery = z.object({
  instructorId: id.optional(),
  courseId: id.optional(),
  from: fromDay.optional(),
  to: toDay.optional()
});

const questionsInput = z.object({
  items: z
    .array(
      z.object({
        id: id.optional(),
        prompt: z.string().trim().min(1).max(200),
        kind: z.enum(["RATING", "YES_NO", "TEXT"]),
        active: z.boolean()
      })
    )
    // Sin ninguna, al reiniciar el servidor regresarían las de costumbre.
    .min(1, "Deja al menos una pregunta. Para dejar de preguntar, apaga la evaluación en los ajustes.")
    // Holgado: las que se apagan por tener respuestas se quedan en la lista.
    .max(100)
});

/** El primer instante del mes de esa fecha, o del que sigue. */
function monthStart(date: Date, plusMonths = 0): Date {
  const { year, month } = localParts(date);
  return fromLocal(year, month + plusMonths, 1);
}

export async function registerSurveyRoutes(server: FastifyInstance) {
  server.post("/surveys/responses", async (request): Promise<Ok> => {
    const auth = await authenticate(request);
    await saveSurvey(auth.userId, parse(surveyInput, request.body), new Date());
    return { ok: true };
  });

  server.get("/surveys/questions", async (request): Promise<SurveyQuestion[]> => {
    await authorize(request, "INSTRUCTORS_MANAGE");
    return surveyQuestions();
  });

  server.put("/surveys/questions", async (request): Promise<SurveyQuestion[]> => {
    const auth = await authorize(request, "INSTRUCTORS_MANAGE");
    const { items } = parse(questionsInput, request.body);
    const changes = await saveSurveyQuestions(items);
    if (changes) {
      await logAdminAction({
        actorId: auth.userId,
        action: "SURVEY_CHANGED",
        summary: `Cambió las preguntas para evaluar instructores. ${changes}`,
        logger: request.log
      });
    }
    return surveyQuestions();
  });

  server.get("/surveys/summary", async (request): Promise<SurveySummary[]> => {
    const auth = await authorizeStaff(request);
    const query = parse(summaryQuery, request.query);
    assertDayOrder(query);
    const own = !can(auth, "INSTRUCTORS_MANAGE");
    const { instructorId, courseId } = query;
    // Quien imparte no escoge fechas: restando unas de otras sabría qué puso una sola persona.
    const range = own ? {} : query;
    // Por meses completos: comparando dos rangos que se llevan un día se sabría qué contestó
    // la única persona que presentó ese día.
    const createdAt = dayFilter({
      from: range.from && monthStart(range.from),
      to: range.to && new Date(monthStart(range.to, 1).getTime() - 1)
    });
    return surveySummaries(
      {
        AND: [
          own ? { instructorId: auth.userId } : {},
          instructorId ? { instructorId } : {},
          courseId ? { courseId } : {},
          createdAt ? { createdAt } : {}
        ]
      },
      { own }
    );
  });
}
