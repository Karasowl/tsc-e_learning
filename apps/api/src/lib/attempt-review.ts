/**
 * Qué contestó una persona en un examen y qué se esperaba, pregunta por pregunta. Sirve
 * para enseñarle su resultado, para que quien la refuerza sepa qué repasar y para revisar
 * un intento viejo aunque el examen haya cambiado.
 */
import { getPrisma } from "@tsc-capacita/db";
import type { GradingQuestionType } from "./grading.js";
import { withoutTags } from "./rich-text.js";
import {
  buildRulesSnapshot,
  parseRulesSnapshot,
  withLiveTexts,
  type RulesSnapshotOption,
  type RulesSnapshotQuestion
} from "./rules-snapshot.js";

export type ReviewedQuestion = {
  id: string;
  type: GradingQuestionType;
  prompt: string;
  topic: string | null;
  correct: boolean;
  answered: boolean;
  given: string;
  expected: string;
  explanation: string | null;
};

type Given = { selectedOptionIds: string[]; text: string | null; texts: string[]; matches: Array<{ optionId: string; value: string }> };

const EMPTY: Given = { selectedOptionIds: [], text: null, texts: [], matches: [] };
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

export async function reviewAttempt(attemptId: string): Promise<ReviewedQuestion[]> {
  const attempt = await getPrisma().quizAttempt.findUniqueOrThrow({
    where: { id: attemptId },
    select: {
      rulesSnapshot: true,
      questionOrder: true,
      answers: { select: { questionId: true, response: true, score: true } },
      quiz: { select: { questions: { include: { options: true }, orderBy: { position: "asc" } } } }
    }
  });

  const live = attempt.quiz.questions;
  const answers = new Map(attempt.answers.map((answer) => [answer.questionId, answer]));
  const sealed = parseRulesSnapshot(attempt.rulesSnapshot);
  const questions = sealed
    ? withLiveTexts(sealed, live).questions
    : buildRulesSnapshot({
        courseVersion: null,
        passingScorePercent: null,
        timeLimitSec: null,
        // Sin copia guardada (intentos de la plataforma anterior), valen las preguntas de
        // hoy: las que le tocaron a la persona o, si no se sabe, todas.
        questions: live
          .filter((question) => question.archivedAt === null || answers.has(question.id))
          .map((question) => ({ ...question, points: Number(question.points) }))
      }).questions;
  const sourceIds = importedOptionIds(live);

  return questions.map((question) => {
    const answer = answers.get(question.id);
    const text = describeGiven(question, readGiven(answer?.response, sourceIds));
    return {
      id: question.id,
      type: question.type,
      prompt: withoutTags(question.prompt ?? ""),
      topic: question.topic,
      correct: answer !== undefined && wasCorrect(answer),
      answered: text !== "",
      given: text || "Sin contestar",
      expected: describeExpected(question),
      explanation: question.explanation && withoutTags(question.explanation)
    };
  });
}

/** Qué opción es cada número con que la nombraba la plataforma anterior. */
export const importedOptionIds = (questions: Array<{ options: Array<{ id: string; sourceId: string | null }> }>): Map<string, string> =>
  new Map(questions.flatMap((question) => question.options.map((option) => [option.sourceId ?? option.id, option.id] as const)));

/** Como se calificó aquel día, aunque la pregunta haya cambiado. */
export function wasCorrect(answer: { response: unknown; score: unknown }): boolean {
  const stored = (answer.response as { isCorrect?: unknown } | null)?.isCorrect;
  return typeof stored === "boolean" ? stored : Number(answer.score ?? 0) > 0;
}

/** Lo que contestó. Entiende también la forma en que lo guardaba la plataforma anterior. */
export function readGiven(response: unknown, sourceIds: Map<string, string>): Given {
  if (!response || typeof response !== "object") {
    return EMPTY;
  }
  const record = response as Record<string, unknown>;
  if (typeof record.givenAnswer === "string") {
    const values = legacyValues(record.givenAnswer);
    const ids = values.map((value) => sourceIds.get(value)).filter((id): id is string => id !== undefined);
    return ids.length > 0
      ? { ...EMPTY, selectedOptionIds: ids }
      : { ...EMPTY, text: values.length === 1 ? values[0]! : null, texts: values.length > 1 ? values : [] };
  }
  const matches = Array.isArray(record.matches) ? record.matches : [];
  return {
    selectedOptionIds: strings(record.selectedOptionIds),
    text: typeof record.text === "string" && record.text.trim() ? record.text.trim() : null,
    texts: strings(record.texts),
    matches: matches.flatMap((item) => {
      const match = item as { optionId?: unknown; value?: unknown } | null;
      return typeof match?.optionId === "string" && typeof match.value === "string"
        ? [{ optionId: match.optionId, value: match.value }]
        : [];
    })
  };
}

/** La plataforma anterior guardaba listas como a:2:{i:0;s:3:"123";i:1;s:3:"124";} o un valor suelto. */
function legacyValues(raw: string): string[] {
  const text = raw.trim();
  if (/^a:\d+:\{/.test(text)) {
    return [...text.matchAll(/s:\d+:"(.*?)";(?=[isa}]|$)/g)].map((match) => match[1]!.trim()).filter(Boolean);
  }
  return text ? [text] : [];
}

const isTextType = (type: GradingQuestionType) => type === "SHORT_TEXT" || type === "FILL_IN_THE_BLANK" || type === "OPEN_ENDED";
const shown = (option: RulesSnapshotOption) => withoutTags(option.label.trim() || option.value);
const sorted = (question: RulesSnapshotQuestion) => [...question.options].sort((a, b) => a.position - b.position);
const steps = (labels: string[]) => labels.map((label, index) => `${index + 1}. ${label}`).join(", ");

function describeGiven(question: RulesSnapshotQuestion, given: Given): string {
  const byId = new Map(question.options.map((option) => [option.id, option]));
  if (isTextType(question.type)) {
    return given.texts.some(Boolean) ? given.texts.map((text) => text || "(vacío)").join(", ") : (given.text ?? "");
  }
  if (question.type === "MATCHING") {
    return given.matches
      .filter((match) => byId.has(match.optionId))
      .map((match) => `${shown(byId.get(match.optionId)!)}: ${match.value}`)
      .join(", ");
  }
  const labels = given.selectedOptionIds.flatMap((id) => (byId.has(id) ? [shown(byId.get(id)!)] : []));
  return question.type === "ORDERING" ? steps(labels) : labels.join(", ");
}

function describeExpected(question: RulesSnapshotQuestion): string {
  const options = sorted(question);
  switch (question.type) {
    case "ORDERING":
      return steps(options.map(shown));
    case "MATCHING":
      return options
        .filter((option) => option.gapMatch)
        .map((option) => `${shown(option)}: ${option.gapMatch}`)
        .join(", ");
    case "SHORT_TEXT":
    case "FILL_IN_THE_BLANK":
    case "OPEN_ENDED": {
      const accepted = options.filter((option) => option.isCorrect);
      return (accepted.length > 0 ? accepted : options).map((option) => withoutTags(option.value.trim() || option.label)).join(", ");
    }
    default:
      return options
        .filter((option) => option.isCorrect)
        .map(shown)
        .join(", ");
  }
}
