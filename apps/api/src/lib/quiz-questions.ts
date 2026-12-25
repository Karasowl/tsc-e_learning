/**
 * Las preguntas de un examen: agregarlas, cambiarlas, ordenarlas y quitarlas. Todo esto
 * corre dentro de `editCourse`, con el curso apartado.
 *
 * Cambiar una pregunta no toca ningún intento, ni siquiera uno abierto: cada quien termina
 * con las que vio al empezar.
 */
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Prisma } from "@prisma/client";
import type { QuestionInput } from "../contract.js";
import type { AuthContext } from "./auth.js";
import { questionProblem } from "./course-check.js";
import { claimAsset } from "./course-structure.js";
import type { GradingQuestionType } from "./grading.js";
import { HttpError, conflict, notFound } from "./http.js";
import type { Db } from "./notify.js";
import { sameItems, setOrder } from "./positions.js";
import { cleanOptions, type CleanOption } from "./question-options.js";
import { editableType, shownOptions } from "./quiz-editor.js";
import { normalizeText } from "./search.js";

/** Las que caben en un intento. */
const QUESTIONS_MAX = 500;

/** El examen al que pertenecen, con su curso ya apartado. */
export type EditedQuiz = { id: string; courseId: string; status: "DRAFT" | "PUBLISHED" | "ARCHIVED" };

// ---------------------------------------------------------------------------
// Qué dice una pregunta
// ---------------------------------------------------------------------------

export const questionContent = {
  type: true,
  prompt: true,
  description: true,
  explanation: true,
  points: true,
  topic: true,
  imageAssetId: true
} satisfies Prisma.QuestionSelect;

export const optionContent = {
  label: true,
  value: true,
  gapMatch: true,
  viewFormat: true,
  isCorrect: true
} satisfies Prisma.QuestionOptionSelect;

const savedSelect = {
  ...questionContent,
  id: true,
  options: { orderBy: { position: "asc" }, select: { ...optionContent, id: true, sourceSystem: true, sourceId: true } }
} satisfies Prisma.QuestionSelect;
type SavedQuestion = Prisma.QuestionGetPayload<{ select: typeof savedSelect }>;

/** Una pregunta como se guarda, sin lo que la identifica. */
type Content = {
  type: GradingQuestionType;
  prompt: string;
  description: string | null;
  explanation: string | null;
  points: number;
  topic: string | null;
  imageAssetId: string | null;
  options: Array<{ label: string; value: string; gapMatch: string | null; viewFormat: string | null; isCorrect: boolean }>;
};

const savedContent = (question: SavedQuestion): Content => ({
  type: question.type,
  prompt: question.prompt,
  description: question.description,
  explanation: question.explanation,
  points: Number(question.points),
  topic: question.topic,
  imageAssetId: question.imageAssetId,
  options: question.options.map(({ label, value, gapMatch, viewFormat, isCorrect }) => ({ label, value, gapMatch, viewFormat, isCorrect }))
});

const newContent = (input: QuestionInput): Content => ({
  type: input.type,
  prompt: input.prompt,
  description: input.description ?? null,
  explanation: input.explanation ?? null,
  points: input.points ?? 1,
  topic: input.topic ?? null,
  imageAssetId: input.imageAssetId ?? null,
  options: cleanOptions(input, null, input.options).map(({ label, gapMatch, isCorrect }) => ({
    label,
    value: label,
    gapMatch,
    viewFormat: null,
    isCorrect
  }))
});

/** Qué le falta a una pregunta que todavía no se guarda. Null si está completa. */
export const inputProblem = (input: QuestionInput): string | null => questionProblem(newContent(input));

/** En un examen publicado, una pregunta a medias le saldría a alguien en ese momento. */
function assertAnswerable(quiz: EditedQuiz, question: Parameters<typeof questionProblem>[0]): void {
  const problem = quiz.status === "PUBLISHED" ? questionProblem(question) : null;
  if (problem) {
    throw new HttpError(409, `El examen ya está publicado y a esta pregunta le falta algo. ${problem}`, { code: "INCOMPLETE" });
  }
}

const activeIds = async (tx: Db, quizId: string): Promise<string[]> => {
  const rows = await tx.question.findMany({ where: { quizId, archivedAt: null }, orderBy: { position: "asc" }, select: { id: true } });
  return rows.map((row) => row.id);
};

const hasOpenAttempts = async (tx: Db, quizId: string): Promise<boolean> =>
  (await tx.quizAttempt.count({ where: { quizId, status: "IN_PROGRESS" } })) > 0;

async function savedQuestion(tx: Db, quizId: string, questionId: string): Promise<SavedQuestion> {
  const question = await tx.question.findFirst({ where: { id: questionId, quizId, archivedAt: null }, select: savedSelect });
  if (!question) {
    throw notFound("Esa pregunta ya no está en el examen.");
  }
  return question;
}

// ---------------------------------------------------------------------------
// Agregar
// ---------------------------------------------------------------------------

/** Las pone al final, en el orden en que vienen. */
async function insertQuestions(tx: Db, quizId: string, questions: Content[]): Promise<string[]> {
  const { _max, _count } = await tx.question.aggregate({
    where: { quizId, archivedAt: null },
    _max: { position: true },
    _count: true
  });
  if (_count + questions.length > QUESTIONS_MAX) {
    throw conflict(`Un examen admite hasta ${QUESTIONS_MAX} preguntas. Quita las que ya no uses.`, "TOO_MANY");
  }
  const start = (_max.position ?? 0) + 1;
  const rows = questions.map((content) => ({ id: randomUUID(), ...content }));
  await tx.question.createMany({ data: rows.map(({ options: _, ...question }, index) => ({ ...question, quizId, position: start + index })) });
  await tx.questionOption.createMany({
    data: rows.flatMap(({ id, options }) => options.map((option, index) => ({ ...option, questionId: id, position: index + 1 })))
  });
  return rows.map((row) => row.id);
}

export async function addQuestion(tx: Db, auth: AuthContext, quiz: EditedQuiz, input: QuestionInput): Promise<void> {
  if (input.imageAssetId) {
    await claimAsset(tx, auth, { courseId: quiz.courseId, assetId: input.imageAssetId, type: "image", field: "imageAssetId" });
  }
  const content = newContent(input);
  assertAnswerable(quiz, content);
  const last = await tx.question.findFirst({
    where: { quizId: quiz.id, archivedAt: null },
    orderBy: { position: "desc" },
    select: savedSelect
  });
  // Un doble toque manda lo mismo dos veces.
  if (!last || !isDeepStrictEqual(savedContent(last), content)) {
    await insertQuestions(tx, quiz.id, [content]);
  }
}

/** Agrega varias, ya completas. Se salta las que el examen ya tenía y regresa cuántas entraron. */
export async function addManyQuestions(tx: Db, quizId: string, questions: QuestionInput[]): Promise<number> {
  const keyOf = (question: { type: GradingQuestionType; prompt: string }) => `${question.type} ${normalizeText(question.prompt)}`;
  const current = await tx.question.findMany({ where: { quizId, archivedAt: null }, select: { type: true, prompt: true } });
  const known = new Set(current.map(keyOf));
  const missing = questions.filter((question) => {
    const key = keyOf(question);
    return !known.has(key) && known.add(key);
  });
  if (missing.length > 0) {
    await insertQuestions(tx, quizId, missing.map(newContent));
  }
  return missing.length;
}

/** La copia queda justo después de la original. */
export async function copyQuestion(tx: Db, quiz: EditedQuiz, questionId: string): Promise<void> {
  const content = savedContent(await savedQuestion(tx, quiz.id, questionId));
  assertAnswerable(quiz, content);
  const ids = await activeIds(tx, quiz.id);
  const place = ids.indexOf(questionId) + 1;
  // Si la que sigue es igual, es una copia que nadie ha tocado y la misma petición otra vez.
  if (ids[place] && isDeepStrictEqual(savedContent(await savedQuestion(tx, quiz.id, ids[place])), content)) {
    return;
  }
  const copies = await insertQuestions(tx, quiz.id, [content]);
  await setOrder(tx, "Question", [...ids.slice(0, place), ...copies, ...ids.slice(place)]);
}

// ---------------------------------------------------------------------------
// Cambiar, ordenar y quitar
// ---------------------------------------------------------------------------

/** Solo toca lo que vino. Regresa la imagen que dejó de usar, por si ya nadie la necesita. */
export async function changeQuestion(
  tx: Db,
  auth: AuthContext,
  input: { quiz: EditedQuiz; questionId: string; changes: Partial<QuestionInput> }
): Promise<string | null> {
  const { quiz, questionId } = input;
  const { options, ...changes } = input.changes;
  const before = await savedQuestion(tx, quiz.id, questionId);
  if (changes.imageAssetId) {
    await claimAsset(tx, auth, { courseId: quiz.courseId, assetId: changes.imageAssetId, type: "image", field: "imageAssetId" });
  }

  const typeBefore = editableType(before.type);
  const { type = typeBefore, prompt = before.prompt } = changes;
  // De las tres depende qué opciones hacen falta. Lo demás no las toca.
  const reshaped = changes.type !== undefined || changes.prompt !== undefined || options !== undefined;
  const nextOptions = reshaped ? cleanOptions({ type, prompt }, typeBefore, options ?? shownOptions(before)) : null;
  assertAnswerable(quiz, {
    type: reshaped ? type : before.type,
    prompt,
    points: changes.points ?? before.points,
    options: nextOptions ?? before.options
  });

  await tx.question.update({ where: { id: questionId }, data: { ...changes, ...(reshaped ? { type } : {}) } });
  if (nextOptions) {
    await saveOptions(tx, before, nextOptions);
  }
  const oldImage = changes.imageAssetId === undefined || changes.imageAssetId === before.imageAssetId ? null : before.imageAssetId;
  // Quien lo está presentando todavía la tiene enfrente.
  return oldImage && !(await hasOpenAttempts(tx, quiz.id)) ? oldImage : null;
}

/** Las que ya existían conservan su identificador: con él se leen los intentos de antes. */
async function saveOptions(tx: Db, question: SavedQuestion, options: CleanOption[]): Promise<void> {
  const before = new Map(question.options.map((option) => [option.id, option]));
  const rows = options.map(({ id, label, gapMatch, isCorrect }, index) => {
    const old = id === null ? undefined : before.get(id);
    // Una que no es de esta pregunta, o que viene dos veces, se guarda como nueva.
    before.delete(id ?? "");
    return {
      ...(old && { id: old.id, viewFormat: old.viewFormat, sourceSystem: old.sourceSystem, sourceId: old.sourceId }),
      questionId: question.id,
      label,
      value: label,
      gapMatch,
      isCorrect,
      position: index + 1
    };
  });
  await tx.questionOption.deleteMany({ where: { questionId: question.id } });
  await tx.questionOption.createMany({ data: rows });
}

export async function orderQuestions(tx: Db, quizId: string, questionIds: string[]): Promise<void> {
  const ids = await activeIds(tx, quizId);
  if (!sameItems(ids, questionIds)) {
    throw conflict("Alguien cambió las preguntas mientras las ordenabas. Vuelve a acomodarlas con las que hay ahora.", "OUTDATED");
  }
  await setOrder(tx, "Question", questionIds);
}

/**
 * Quita una pregunta. Si alguien la contestó, o la puede tener enfrente en este momento,
 * solo se retira: sus resultados la siguen citando. Regresa la imagen que usaba, por si ya
 * nadie la necesita.
 */
export async function removeQuestion(tx: Db, quiz: EditedQuiz, questionId: string, now: Date): Promise<string | null> {
  const { imageAssetId } = await savedQuestion(tx, quiz.id, questionId);
  const ids = await activeIds(tx, quiz.id);
  if (quiz.status === "PUBLISHED" && ids.length === 1) {
    throw conflict("Es la única pregunta de un examen publicado. Agrega otra antes de borrarla, o regresa el examen a borrador.", "LAST_QUESTION");
  }
  const cited =
    quiz.status === "PUBLISHED" ||
    (await tx.quizAnswer.count({ where: { questionId } })) > 0 ||
    (await hasOpenAttempts(tx, quiz.id));
  if (cited) {
    const { _min } = await tx.question.aggregate({ where: { quizId: quiz.id }, _min: { position: true } });
    // Las retiradas llevan lugar negativo, para no ocupar el de ninguna otra.
    await tx.question.update({
      where: { id: questionId },
      data: { archivedAt: now, position: Math.min(0, _min.position ?? 0) - 1 }
    });
  } else {
    await tx.question.delete({ where: { id: questionId } });
  }
  await setOrder(tx, "Question", ids.filter((id) => id !== questionId));
  return cited ? null : imageAssetId;
}
