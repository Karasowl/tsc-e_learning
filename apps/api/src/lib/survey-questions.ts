/** Las preguntas con las que se evalúa a los instructores. Se guardan todas juntas, en su orden. */
import { getPrisma } from "@tsc-capacita/db";
import type { SurveyQuestion, SurveyQuestionKind } from "../contract.js";
import { transaction, type Db } from "./notify.js";
import { surveyQuestionSelect } from "./survey-form.js";
import { listText } from "./text.js";

export function surveyQuestions(client: Db = getPrisma()): Promise<SurveyQuestion[]> {
  return client.surveyQuestion.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }], select: surveyQuestionSelect });
}

type QuestionInput = { id?: string | undefined; prompt: string; kind: SurveyQuestionKind; active: boolean };

/**
 * Deja la lista como viene. La que ya tiene respuestas no se borra: se apaga y sus
 * resultados se siguen viendo. Regresa qué anotar, o null si quedó igual.
 */
export function saveSurveyQuestions(items: QuestionInput[]): Promise<string | null> {
  return transaction(async (tx) => {
    // Dos personas guardando a la vez pasan una tras otra.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('preguntas-de-encuesta', 0))`;
    const before = await surveyQuestions(tx);
    const answered = new Set(
      (await tx.surveyQuestion.findMany({ where: { answers: { some: {} } }, select: { id: true } })).map((question) => question.id)
    );
    const known = new Map(before.map((question) => [question.id, question]));
    const kept = new Set<string>();
    for (const [position, { id = "", prompt, kind, active }] of items.entries()) {
      const current = kept.has(id) ? undefined : known.get(id);
      // Un "sí" no se puede leer como calificación: con respuestas, cambiar el tipo es otra pregunta.
      if (current && (current.kind === kind || !answered.has(id))) {
        kept.add(id);
        await tx.surveyQuestion.update({ where: { id }, data: { prompt, kind, active, position } });
      } else {
        await tx.surveyQuestion.create({ data: { prompt, kind, active, position } });
      }
    }
    const gone = before.filter((question) => !kept.has(question.id)).map((question) => question.id);
    await tx.surveyQuestion.deleteMany({ where: { id: { in: gone, notIn: [...answered] } } });
    await tx.surveyQuestion.updateMany({ where: { id: { in: gone } }, data: { active: false, position: items.length } });
    return describe(before, await surveyQuestions(tx));
  });
}

const ANSWERED_WITH: Record<SurveyQuestionKind, string> = { RATING: "del 1 al 5", YES_NO: "con sí o no", TEXT: "con sus palabras" };

function describe(before: SurveyQuestion[], after: SurveyQuestion[]): string | null {
  const old = new Map(before.map((question) => [question.id, question]));
  const left = new Set(after.map((question) => question.id));
  const say = (what: string, questions: SurveyQuestion[]) =>
    questions.length > 0 ? [`${what} ${listText(questions.map((question) => `"${question.prompt}"`), 5)}.`] : [];
  const parts = [
    ...say("Agregó", after.filter((question) => !old.has(question.id))),
    ...say("Quitó", before.filter((question) => !left.has(question.id))),
    ...say("Apagó", after.filter((question) => !question.active && old.get(question.id)?.active)),
    ...say("Volvió a usar", after.filter((question) => question.active && old.get(question.id)?.active === false)),
    ...after.flatMap(({ id, prompt, kind }) => {
      const { prompt: oldPrompt, kind: oldKind } = old.get(id) ?? { prompt, kind };
      return [
        ...(oldPrompt === prompt ? [] : [`Cambió "${oldPrompt}" por "${prompt}".`]),
        ...(oldKind === kind ? [] : [`"${prompt}" se contestaba ${ANSWERED_WITH[oldKind]} y ahora ${ANSWERED_WITH[kind]}.`])
      ];
    })
  ];
  if (parts.length > 0) {
    return parts.join(" ");
  }
  return after.some((question, index) => question.id !== before[index]?.id) ? "Cambió el orden." : null;
}
