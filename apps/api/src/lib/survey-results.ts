/**
 * Cómo evalúan a cada instructor. Con pocas respuestas no se enseña nada, para que nadie
 * pueda adivinar quién contestó qué.
 */
import { getPrisma } from "@tsc-capacita/db";
import { getSettings } from "./settings.js";

export type InstructorRating = { average: number; responses: number };

/**
 * Promedio de 1 a 5 de cada instructor y cuántas evaluaciones lleva, las mismas que cuenta su
 * ficha (`survey-summary.ts`). Quien no junta las calificaciones mínimas no aparece.
 */
export async function instructorRatings(instructorIds?: string[]): Promise<Map<string, InstructorRating>> {
  const [settings, responses] = await Promise.all([
    getSettings(),
    getPrisma().surveyResponse.findMany({
      where: { instructorId: instructorIds ? { in: instructorIds } : { not: null }, answers: { some: {} } },
      select: {
        instructorId: true,
        answers: { where: { question: { kind: "RATING" }, value: { not: null } }, select: { value: true } }
      }
    })
  ]);
  const byInstructor = new Map<string, { values: number[]; rated: number; responses: number }>();
  for (const response of responses) {
    const current = byInstructor.get(response.instructorId!) ?? { values: [], rated: 0, responses: 0 };
    current.values.push(...response.answers.map((answer) => answer.value!));
    current.rated += response.answers.length > 0 ? 1 : 0;
    current.responses += 1;
    byInstructor.set(response.instructorId!, current);
  }
  return new Map(
    [...byInstructor]
      // Una pregunta de sí o no, o un comentario, no traen calificación.
      .filter(([, item]) => item.values.length > 0 && item.rated >= settings.surveys.minResponses)
      .map(([id, item]) => [
        id,
        {
          average: Math.round((item.values.reduce((sum, value) => sum + value, 0) / item.values.length) * 10) / 10,
          responses: item.responses
        }
      ])
  );
}
