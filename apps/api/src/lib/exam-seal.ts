/**
 * El sello de un intento: las preguntas que le tocaron a la persona, en qué orden y con
 * qué reglas. Se arma al abrirlo y desde ahí todo sale de él: lo que se ve, lo que se
 * califica y lo que se revisa. Editar el examen a la mitad no cambia nada.
 *
 * También es la aduana con el teléfono. Lo que sale nunca dice cuál es la respuesta, ni por
 * el orden ni por los identificadores, y lo que entra se recorta a lo que el intento
 * preguntó.
 */
import { createHmac, randomInt } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { ExamAnswer, ExamQuestion, QuestionType } from "../contract.js";
import { getConfig } from "./config.js";
import { questionProblem } from "./course-check.js";
import { countGaps } from "./grading.js";
import type { Db } from "./notify.js";
import { withoutTags } from "./rich-text.js";
import { cutText } from "./text.js";
import {
  buildRulesSnapshot,
  parseRulesSnapshot,
  RULES_SNAPSHOT_FORMAT,
  withLiveTexts,
  type RulesSnapshot,
  type RulesSnapshotQuestion
} from "./rules-snapshot.js";

// ---------------------------------------------------------------------------
// Armarlo
// ---------------------------------------------------------------------------

/** Valor de Quiz.questionsOrder cuando las preguntas y las opciones salen revueltas. */
export const RANDOM_ORDER = "rand";

/** Lo que hace falta de un examen para sellarlo. */
export const sealSelect = {
  timeLimitSec: true,
  questionsOrder: true,
  questionsPerAttempt: true,
  course: { select: { version: true } },
  questions: {
    where: { archivedAt: null },
    orderBy: { position: "asc" },
    select: {
      id: true,
      type: true,
      prompt: true,
      description: true,
      explanation: true,
      topic: true,
      points: true,
      imageAssetId: true,
      options: {
        orderBy: { position: "asc" },
        select: { id: true, label: true, value: true, gapMatch: true, isCorrect: true, position: true }
      }
    }
  }
} satisfies Prisma.QuizSelect;
type SealedQuiz = Prisma.QuizGetPayload<{ select: typeof sealSelect }>;

/**
 * Azar de verdad y no una cuenta a partir del intento: este código es público, y con la
 * cuenta cualquiera podría deshacer la revoltura.
 */
function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}

/**
 * Escoge al azar cuántas preguntas salen. Cada tema aporta según cuántas tiene y, si caben
 * todos, ninguno se queda fuera.
 */
export function pickQuestions<T extends { topic: string | null }>(questions: T[], count: number): T[] {
  const byTopic = new Map<string, T[]>();
  for (const question of shuffle(questions)) {
    const topic = question.topic?.trim().toLowerCase() ?? "";
    byTopic.set(topic, [...(byTopic.get(topic) ?? []), question]);
  }
  const topics = [...byTopic.values()].map((pool) => ({ pool, taken: 0 }));
  const everyoneFits = count >= topics.length;
  const turn = ({ pool, taken }: { pool: T[]; taken: number }) =>
    taken === pool.length ? -1 : everyoneFits && taken === 0 ? Infinity : pool.length / (2 * taken + 1);

  const picked: T[] = [];
  while (picked.length < Math.min(count, questions.length)) {
    const next = topics.reduce((best, topic) => (turn(topic) > turn(best) ? topic : best));
    picked.push(next.pool[next.taken]!);
    next.taken += 1;
  }
  return picked;
}

const inOrder = (options: Array<{ position: number }>) =>
  options.every((option, index) => index === 0 || options[index - 1]!.position < option.position);

/** "Ordenar" nunca llega resuelta: quien no mueve nada no puede tenerla bien. */
const unsolved = <T extends { position: number }>(options: T[]): T[] =>
  inOrder(options) ? [...options.slice(1), ...options.slice(0, 1)] : options;

/** "Todas las anteriores" solo se entiende en su lugar. */
const NAMES_OTHERS = /\b(todas|todos|ningun[ao]|ambas|ambos|anterior(es)?)\b/i;

/** En el orden en que se van a ver. Un renglón vacío no es una opción: `questionProblem` tampoco lo cuenta. */
function arrange(question: SealedQuiz["questions"][number], random: boolean) {
  const options = question.options.filter((option) => option.label.trim() !== "");
  if (question.type === "ORDERING") {
    return unsolved(shuffle(options));
  }
  const choice = question.type === "SINGLE_CHOICE" || question.type === "MULTIPLE_CHOICE";
  return random && choice && !options.some((option) => NAMES_OTHERS.test(option.label)) ? shuffle(options) : options;
}

/** Null si el examen no tiene ni una pregunta que se pueda contestar. */
export function sealExam(quiz: SealedQuiz, rules: { passingPercent: number; now: Date }): RulesSnapshot | null {
  const random = quiz.questionsOrder === RANDOM_ORDER;
  const valid = quiz.questions.filter((question) => questionProblem(question) === null);
  const picked = pickQuestions(valid, quiz.questionsPerAttempt || valid.length);
  if (picked.length === 0) {
    return null;
  }
  const chosen = random ? shuffle(picked) : valid.filter((question) => picked.includes(question));
  return buildRulesSnapshot({
    courseVersion: quiz.course.version,
    passingScorePercent: rules.passingPercent,
    timeLimitSec: quiz.timeLimitSec || null,
    capturedAt: rules.now,
    questions: chosen.map((question) => ({
      ...question,
      points: Number(question.points),
      prompt: withoutTags(question.prompt),
      description: question.description && withoutTags(question.description),
      explanation: question.explanation && withoutTags(question.explanation),
      options: arrange(question, random)
    }))
  });
}

// ---------------------------------------------------------------------------
// Leerlo
// ---------------------------------------------------------------------------

/** Null si está dañado: ese intento ya no se puede servir ni calificar. */
export async function loadSeal(
  client: Db,
  attempt: { rulesSnapshot: Prisma.JsonValue; totalQuestions: number | null }
): Promise<RulesSnapshot | null> {
  const seal = parseRulesSnapshot(attempt.rulesSnapshot);
  // Al leerlo se descartan las preguntas que no se entienden: si falta una, calificar lo
  // demás le subiría o le bajaría el resultado.
  if (!seal || seal.questions.length === 0 || seal.questions.length !== (attempt.totalQuestions ?? seal.questions.length)) {
    return null;
  }
  if (seal.format >= RULES_SNAPSHOT_FORMAT) {
    return seal;
  }
  const live = await client.question.findMany({
    where: { id: { in: seal.questions.map((question) => question.id) } },
    select: { id: true, prompt: true, description: true, explanation: true, topic: true, imageAssetId: true }
  });
  return withLiveTexts(seal, live);
}

// ---------------------------------------------------------------------------
// Lo que sale hacia el teléfono
// ---------------------------------------------------------------------------

/**
 * Con qué identificador viaja una opción. El de la base delata en qué orden se escribieron,
 * que en "Ordenar" es la respuesta.
 */
function publicId(attemptId: string, value: string): string {
  return createHmac("sha256", getConfig().sealSecret).update(`examen:${attemptId}:${value}`).digest("base64url").slice(0, 16);
}

/** Revuelto siempre igual para ese intento, sin guardar nada. */
function mixed<T>(attemptId: string, items: T[], keyOf: (item: T) => string): T[] {
  return items
    .map((item) => ({ item, key: publicId(attemptId, keyOf(item)) }))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map(({ item }) => item);
}

/** Escribir la respuesta y ver las aceptadas no van juntas. */
const isWritten = (type: QuestionType) => type === "SHORT_TEXT" || type === "FILL_IN_THE_BLANK";

/** Las preguntas abiertas heredadas no se califican solas, así que ni se preguntan. */
const isAsked = (question: RulesSnapshotQuestion): question is RulesSnapshotQuestion & { type: QuestionType } =>
  question.type !== "OPEN_ENDED";

export function questionsForPhone(attemptId: string, seal: RulesSnapshot, imageUrl: (assetId: string) => string | null): ExamQuestion[] {
  return seal.questions.filter(isAsked).map((question) => {
    // Los intentos de antes guardaban "Ordenar" ya resuelta y se revolvía al enseñarla.
    const options =
      question.type === "ORDERING" && inOrder(question.options)
        ? unsolved(mixed(attemptId, question.options, (option) => option.id))
        : question.options;
    const pool = question.options.map((option) => option.gapMatch?.trim() ?? "").filter(Boolean);
    return {
      id: question.id,
      type: question.type,
      prompt: question.prompt ?? "",
      description: question.description,
      imageUrl: question.imageAssetId ? imageUrl(question.imageAssetId) : null,
      points: question.points,
      options: isWritten(question.type)
        ? []
        : options.map((option) => ({ id: publicId(attemptId, option.id), label: option.label.trim() || option.value })),
      matchPool: question.type === "MATCHING" ? mixed(attemptId, [...new Set(pool)], (value) => value) : [],
      gaps: question.type === "FILL_IN_THE_BLANK" ? countGaps(question.prompt ?? "") : 0
    };
  });
}

/** Lo que ya había contestado, con los mismos identificadores que las preguntas. */
export function answersForPhone(attemptId: string, answers: ExamAnswer[]): ExamAnswer[] {
  return answers.map((answer) => ({
    ...answer,
    ...(answer.selectedOptionIds ? { selectedOptionIds: answer.selectedOptionIds.map((id) => publicId(attemptId, id)) } : {}),
    ...(answer.matches
      ? { matches: answer.matches.map(({ optionId, value }) => ({ optionId: publicId(attemptId, optionId), value })) }
      : {})
  }));
}

// ---------------------------------------------------------------------------
// Lo que entra
// ---------------------------------------------------------------------------

// Un texto demasiado largo se recorta en vez de rechazarse: si no, dejaría sin guardar todo
// lo demás que contestó.
const written = z.string().transform((value) => cutText(value, 1000));
const optionId = z.string().max(60);

export const answersInput = z
  .array(
    z.object({
      questionId: z.string().max(60),
      selectedOptionIds: z.array(optionId).max(60).optional(),
      text: written.optional(),
      texts: z.array(written).max(60).optional(),
      matches: z.array(z.object({ optionId, value: written })).max(60).optional()
    })
  )
  .max(500);
export type AnswersInput = z.output<typeof answersInput>;

/**
 * De cada respuesta deja solo lo que su pregunta admite, con el identificador de la base.
 * Lo que no es de este intento se ignora. Si una pregunta viene dos veces vale la última.
 */
export function readAnswers(attemptId: string, seal: RulesSnapshot, answers: AnswersInput): ExamAnswer[] {
  const questions = new Map(seal.questions.map((question) => [question.id, question]));
  const result = new Map<string, ExamAnswer>();
  for (const answer of answers) {
    const question = questions.get(answer.questionId);
    if (question) {
      result.set(question.id, { questionId: question.id, ...given(attemptId, question, answer) });
    }
  }
  return [...result.values()];
}

/** Lo que se guardó sobre la marcha. Si algo no se entiende, es como si no hubiera nada. */
export function readDraft(attemptId: string, seal: RulesSnapshot, draft: Prisma.JsonValue): ExamAnswer[] {
  const parsed = answersInput.safeParse(draft);
  return parsed.success ? readAnswers(attemptId, seal, parsed.data) : [];
}

function given(attemptId: string, question: RulesSnapshotQuestion, answer: AnswersInput[number]): Omit<ExamAnswer, "questionId"> {
  // El borrador guardado trae los de la base y el teléfono los públicos: se entienden los dos.
  const ids = new Map(
    question.options.flatMap(({ id }): Array<[string, string]> => [
      [publicId(attemptId, id), id],
      [id, id]
    ])
  );
  switch (question.type) {
    case "MATCHING": {
      const matches = new Map<string, string>();
      for (const match of answer.matches ?? []) {
        const id = ids.get(match.optionId);
        if (id && match.value.trim()) {
          matches.set(id, match.value);
        }
      }
      return { matches: [...matches].map(([id, value]) => ({ optionId: id, value })) };
    }
    case "FILL_IN_THE_BLANK": {
      const gaps = countGaps(question.prompt ?? "");
      return gaps > 1 ? { texts: (answer.texts ?? []).slice(0, gaps) } : { text: answer.text ?? answer.texts?.[0] ?? "" };
    }
    case "SHORT_TEXT":
    case "OPEN_ENDED":
      return { text: answer.text ?? "" };
    default:
      return { selectedOptionIds: [...new Set((answer.selectedOptionIds ?? []).flatMap((id) => ids.get(id) ?? []))] };
  }
}
