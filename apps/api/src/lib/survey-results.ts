/**
 * Cómo evalúan a cada instructor. Con pocas respuestas no se enseña nada, para que nadie
 * pueda adivinar quién contestó qué.
 */
import { getPrisma } from "@tsc-capacita/db";
import { groupBy } from "./client-report-facts.js";
import { getSettings } from "./settings.js";

export type InstructorRating = { average: number; responses: number };

/** Promedio de 1 a 5 con una decimal. El 5 cerrado solo sale si todas fueron de 5. */
export function starAverage(values: number[]): number {
  const exact = values.reduce((sum, value) => sum + value, 0) / values.length;
  return exact < 5 ? Math.min(4.9, Math.round(exact * 10) / 10) : 5;
}

/**
 * Las que ya puede ver quien imparte. Entran por grupos de `minimum` personas distintas, curso por
 * curso: si entraran de una en una, comparar antes y después de un examen, o un curso contra el
 * total, diría qué puso cada quien. Van de la más vieja a la más nueva.
 */
export function countable<Response extends { userId: string | null; courseId: string }>(oldestFirst: Response[], minimum: number): Response[] {
  return [...groupBy(oldestFirst, (response) => response.courseId).values()].flatMap((list) => {
    const people = new Set<string>();
    let counted = 0;
    list.forEach(({ userId }, index) => {
      people.add(userId ?? String(index));
      if (people.size >= minimum) {
        counted = index + 1;
        people.clear();
      }
    });
    return list.slice(0, counted);
  });
}

/**
 * Promedio de 1 a 5 de cada instructor y cuántas evaluaciones lleva, las mismas que cuenta su
 * ficha (`survey-summary.ts`). Quien no junta las calificaciones mínimas no aparece.
 */
export async function instructorRatings(instructorIds?: string[], options = { own: false }): Promise<Map<string, InstructorRating>> {
  const [settings, received] = await Promise.all([
    getSettings(),
    getPrisma().surveyResponse.findMany({
      where: { instructorId: instructorIds ? { in: instructorIds } : { not: null }, answers: { some: {} } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        instructorId: true,
        userId: true,
        courseId: true,
        answers: { where: { question: { kind: "RATING" }, value: { not: null } }, select: { value: true } }
      }
    })
  ]);
  const byInstructor = new Map<string, { values: number[]; rated: number; responses: number }>();
  for (const response of options.own ? countable(received, settings.surveys.minResponses) : received) {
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
      .map(([id, item]) => [id, { average: starAverage(item.values), responses: item.responses }])
  );
}
