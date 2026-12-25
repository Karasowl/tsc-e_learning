/**
 * El examen tal como lo vio la persona.
 *
 * Al empezar un intento se guarda una copia de las preguntas, las respuestas correctas y
 * el mínimo para aprobar (`QuizAttempt.rulesSnapshot`). Se presenta, se califica y se
 * revisa siempre con esa copia: si mañana alguien edita el examen, un resultado de ayer
 * no cambia ni se queda sin preguntas.
 *
 * El formato 1 (intentos de antes) solo traía tipo, puntos y opciones. A esos les faltan
 * los textos, y se completan con la pregunta viva (ver `withLiveTexts`).
 */
import { countGaps, type GradingQuestion, type GradingQuestionType } from "./grading.js";

export const RULES_SNAPSHOT_FORMAT = 2;
export const DEFAULT_PASSING_PERCENT = 80;

export type RulesSnapshotOption = {
  id: string;
  label: string;
  value: string;
  gapMatch: string | null;
  isCorrect: boolean;
  position: number;
};

export type RulesSnapshotQuestion = {
  id: string;
  type: GradingQuestionType;
  points: number;
  /** Null solo en intentos de antes. */
  prompt: string | null;
  description: string | null;
  explanation: string | null;
  topic: string | null;
  imageAssetId: string | null;
  options: RulesSnapshotOption[];
};

export type RulesSnapshot = {
  format: number;
  capturedAt: string;
  courseVersion: number | null;
  passingScorePercent: number;
  timeLimitSec: number | null;
  totalMarks: number;
  /** En el orden en que le salieron a la persona. */
  questions: RulesSnapshotQuestion[];
};

/** Sin mínimo definido vale el de la plataforma. */
export function normalizePassingPercent(passing: number | null | undefined): number {
  return typeof passing === "number" && Number.isFinite(passing) ? passing : DEFAULT_PASSING_PERCENT;
}

/** Lo que hace falta de una pregunta para sellarla. */
export type SnapshotSource = GradingQuestion &
  Partial<Pick<RulesSnapshotQuestion, "prompt" | "description" | "explanation" | "topic" | "imageAssetId">>;

export function buildRulesSnapshot(input: {
  courseVersion: number | null;
  passingScorePercent: number | null;
  timeLimitSec: number | null;
  questions: SnapshotSource[];
  capturedAt?: Date;
}): RulesSnapshot {
  const questions = input.questions.map(
    (question): RulesSnapshotQuestion => ({
      id: question.id,
      type: question.type,
      points: question.points,
      prompt: question.prompt ?? null,
      description: question.description ?? null,
      explanation: question.explanation ?? null,
      topic: question.topic?.trim() || null,
      imageAssetId: question.imageAssetId ?? null,
      options: question.options.map((option) => ({
        id: option.id,
        label: option.label,
        value: option.value,
        gapMatch: option.gapMatch,
        isCorrect: option.isCorrect,
        position: option.position
      }))
    })
  );

  return {
    format: RULES_SNAPSHOT_FORMAT,
    capturedAt: (input.capturedAt ?? new Date()).toISOString(),
    courseVersion: input.courseVersion,
    passingScorePercent: normalizePassingPercent(input.passingScorePercent),
    timeLimitSec: input.timeLimitSec ?? null,
    totalMarks: sumPoints(questions),
    questions
  };
}

/** Lee la copia guardada. Null si no hay o no sirve: entonces vale el examen de hoy. */
export function parseRulesSnapshot(value: unknown): RulesSnapshot | null {
  const snapshot = asRecord(value);
  if (!snapshot) {
    return null;
  }
  const passing = snapshot.passingScorePercent;
  if (typeof passing !== "number" || !Number.isFinite(passing) || !Array.isArray(snapshot.questions)) {
    return null;
  }
  const questions = snapshot.questions
    .map(parseSnapshotQuestion)
    .filter((question): question is RulesSnapshotQuestion => question !== null);

  return {
    format: typeof snapshot.format === "number" ? snapshot.format : 0,
    capturedAt: typeof snapshot.capturedAt === "string" ? snapshot.capturedAt : "",
    courseVersion: typeof snapshot.courseVersion === "number" ? snapshot.courseVersion : null,
    passingScorePercent: passing,
    timeLimitSec: typeof snapshot.timeLimitSec === "number" ? snapshot.timeLimitSec : null,
    totalMarks: typeof snapshot.totalMarks === "number" ? snapshot.totalMarks : sumPoints(questions),
    questions
  };
}

/** El mínimo que rige un intento: el sellado o, si no hay sello, el de hoy. */
export function effectivePassingPercent(snapshot: RulesSnapshot | null, livePassing: number | null): number {
  return snapshot ? snapshot.passingScorePercent : normalizePassingPercent(livePassing);
}

/** Preguntas listas para calificar. */
export function snapshotGradingQuestions(snapshot: RulesSnapshot): GradingQuestion[] {
  return snapshot.questions.map((question) => ({
    id: question.id,
    type: question.type,
    points: question.points,
    gaps: question.type === "FILL_IN_THE_BLANK" ? countGaps(question.prompt ?? "") : 0,
    options: question.options.map((option) => ({ ...option }))
  }));
}

type LiveTexts = Pick<RulesSnapshotQuestion, "prompt" | "description" | "explanation" | "topic" | "imageAssetId"> & {
  id: string;
};

/** Pone a un sello de antes los textos que no guardaba, tomados de las preguntas de hoy. */
export function withLiveTexts(snapshot: RulesSnapshot, live: LiveTexts[]): RulesSnapshot {
  if (snapshot.format >= 2) {
    return snapshot;
  }
  const byId = new Map(live.map((question) => [question.id, question]));
  return {
    ...snapshot,
    questions: snapshot.questions.map((question) => {
      const texts = byId.get(question.id);
      return {
        ...question,
        prompt: question.prompt ?? texts?.prompt ?? "Pregunta retirada del examen",
        description: question.description ?? texts?.description ?? null,
        explanation: question.explanation ?? texts?.explanation ?? null,
        topic: question.topic ?? texts?.topic ?? null,
        imageAssetId: question.imageAssetId ?? texts?.imageAssetId ?? null
      };
    })
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

const textOrNull = (value: unknown) => (typeof value === "string" ? value : null);

function parseSnapshotQuestion(value: unknown): RulesSnapshotQuestion | null {
  const question = asRecord(value);
  if (!question || typeof question.id !== "string" || typeof question.type !== "string") {
    return null;
  }
  return {
    id: question.id,
    type: question.type as GradingQuestionType,
    points: typeof question.points === "number" ? question.points : 0,
    prompt: textOrNull(question.prompt),
    description: textOrNull(question.description),
    explanation: textOrNull(question.explanation),
    topic: textOrNull(question.topic),
    imageAssetId: textOrNull(question.imageAssetId),
    options: Array.isArray(question.options)
      ? question.options.map(parseSnapshotOption).filter((option): option is RulesSnapshotOption => option !== null)
      : []
  };
}

function parseSnapshotOption(value: unknown): RulesSnapshotOption | null {
  const option = asRecord(value);
  if (!option || typeof option.id !== "string") {
    return null;
  }
  return {
    id: option.id,
    label: textOrNull(option.label) ?? "",
    value: textOrNull(option.value) ?? "",
    gapMatch: textOrNull(option.gapMatch),
    isCorrect: option.isCorrect === true,
    position: typeof option.position === "number" ? option.position : 0
  };
}

function sumPoints(questions: Array<{ points: number }>): number {
  return Number(questions.reduce((sum, question) => sum + question.points, 0).toFixed(2));
}
