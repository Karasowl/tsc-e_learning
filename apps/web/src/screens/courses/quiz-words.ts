/** Con qué palabras se dice cada cosa de un examen a quien lo arma. */
import { ArrowLeftRight, CircleDot, ListOrdered, PenLine, SquareCheck, TextCursorInput, ToggleLeft, type LucideIcon } from "lucide-react";
import type { FeedbackMode, QuestionEditor, QuestionType, QuizEditor } from "@/lib/contract";
import { minutesText, numberText, percentText, plural } from "@/lib/format";
import { gapsIn, waysToSay } from "./question-draft";

export type Quiz = QuizEditor;

/**
 * En el orden en que más se usan, cada uno con un ejemplo para escoger sin tener que probar. El
 * ejemplo cabe en un renglón: con dos, los últimos tipos quedan fuera de la vista.
 */
export const QUESTION_TYPES: ReadonlyArray<{ type: QuestionType; icon: LucideIcon; example: string }> = [
  { type: "SINGLE_CHOICE", icon: CircleDot, example: "¿Quién autoriza la entrada?" },
  { type: "MULTIPLE_CHOICE", icon: SquareCheck, example: "¿Qué se anota de cada visita?" },
  { type: "TRUE_FALSE", icon: ToggleLeft, example: "El gafete se devuelve al salir." },
  { type: "FILL_IN_THE_BLANK", icon: TextCursorInput, example: "Toda visita entrega su ___." },
  { type: "SHORT_TEXT", icon: PenLine, example: "¿Con qué clave se pide apoyo?" },
  { type: "MATCHING", icon: ArrowLeftRight, example: "Cada clave con lo que quiere decir." },
  { type: "ORDERING", icon: ListOrdered, example: "Los pasos para revisar un vehículo." }
];

/** Qué se le enseña al terminar. */
export const FEEDBACK: Record<FeedbackMode, { label: string; hint: string }> = {
  TOPICS: { label: "Solo los temas que debe repasar", hint: "No sabe cuáles falló, así nadie pasa las respuestas." },
  ERRORS: { label: "También en qué preguntas falló", hint: "Ve cuáles tuvo mal, sin la respuesta correcta." },
  FULL: { label: "También la respuesta correcta", hint: "La ve cuando ya aprobó, con su explicación. Antes no, para no regalarle el siguiente intento." }
};

/** Lo correcto de una pregunta, un renglón por cosa. */
export function rightAnswers({ type, prompt, options }: Pick<QuestionEditor, "type" | "prompt" | "options">): string[] {
  switch (type) {
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE":
    case "TRUE_FALSE":
      return options.flatMap((option) => (option.correct && option.label ? option.label : []));
    case "MATCHING":
      return options.map((option) => `${option.label}: ${option.match ?? ""}`);
    case "ORDERING":
      return options.map((option) => option.label);
    case "SHORT_TEXT":
    case "FILL_IN_THE_BLANK": {
      const labels = options.flatMap((option) => (option.label ? option.label : []));
      const several = type === "FILL_IN_THE_BLANK" && gapsIn(prompt) > 1;
      const text = several ? labels.map((label) => waysToSay(label)[0]).join(", ") : labels.join(" o ");
      return text ? [text] : [];
    }
  }
}

export const isReady = (question: Pick<QuestionEditor, "problem">) => question.problem === null;
export const pointsOf = (questions: QuestionEditor[]) => questions.reduce((sum, question) => sum + question.points, 0);

/** Los números que mueven el examen. Null mientras alguien los está escribiendo. */
export type ShapeRules = { timeLimitMin: number | null; passingPercent: number | null; questionsPerAttempt: number | null };

export const timeInWords = (minutes: number | null) =>
  !minutes ? "sin límite de tiempo" : minutes < 60 && Number.isInteger(minutes) ? plural(minutes, "minuto", "minutos") : minutesText(minutes);

/** "Salen 10 de 24 preguntas, 20 minutos, se aprueba con 80%, que son 8 de 10." Solo cuenta las que ya se pueden contestar. */
export function examInWords({ timeLimitMin, passingPercent, questionsPerAttempt }: ShapeRules, questions: QuestionEditor[]): string {
  const ready = questions.filter(isReady);
  const total = ready.length;
  if (total === 0) {
    return "Todavía no tiene preguntas que se puedan contestar.";
  }
  const served = Math.min(questionsPerAttempt || total, total);
  const count = served < total ? `Salen ${served} de ${total} preguntas` : total === 1 ? "Sale 1 pregunta" : `Salen las ${total} preguntas`;
  const passing = passingPercent && passingPercent <= 100 ? `, se aprueba con ${percentText(passingPercent)}${neededInWords(ready, served, passingPercent)}` : "";
  return `${count}, ${timeInWords(timeLimitMin)}${passing}.`;
}

/** Aprobar se decide por puntos: en preguntas solo se puede decir si todas valen lo mismo. */
function neededInWords(ready: QuestionEditor[], served: number, passingPercent: number): string {
  const needed = (total: number) => Math.ceil((total * passingPercent) / 100 - 1e-9);
  if (ready.every((question) => question.points === ready[0]?.points)) {
    return `, que son ${needed(served)} de ${served}`;
  }
  const points = pointsOf(ready);
  return served === ready.length && Number.isInteger(points) ? `, que son ${needed(points)} de ${numberText(points)} puntos` : "";
}

/** Cuántas preguntas hay de cada tema, de más a menos. */
export function topicCounts(questions: QuestionEditor[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const { topic } of questions) {
    if (topic) {
      counts.set(topic, (counts.get(topic) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"));
}
