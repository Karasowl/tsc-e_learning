/**
 * Los exámenes de un curso: agregarlos, cambiar sus reglas, publicarlos y quitarlos. Todo
 * esto corre dentro de `editCourse`, con el curso apartado.
 */
import type { Prisma } from "@prisma/client";
import { changed, changesText } from "./changes.js";
import { questionProblem } from "./course-check.js";
import { minutesOf, type OpenedCourse } from "./course-editor.js";
import { recalculate } from "./course-recalc.js";
import { newSlug } from "./course-structure.js";
import { HttpError, notFound } from "./http.js";
import type { Db } from "./notify.js";
import { newExam, quizData, type QuizChanges } from "./quiz-rules.js";
import { normalizePassingPercent } from "./rules-snapshot.js";
import type { OrgSettings } from "./settings.js";
import { listText, percentText, plural } from "./text.js";
import { numberOrNull } from "./views.js";

const incomplete = (message: string, fields: Record<string, string> = {}) => new HttpError(409, message, { code: "INCOMPLETE", fields });

type NewQuiz = QuizChanges & { title: string; status?: "DRAFT" | "PUBLISHED" };

/** Nace con las reglas de costumbre en lo que no hayan dicho. */
export async function addQuiz(tx: Db, input: { courseId: string; settings: OrgSettings; quiz: NewQuiz }): Promise<string> {
  const { courseId, settings, quiz } = input;
  const { status, ...changes } = quiz;
  if (status === "PUBLISHED") {
    throw incomplete("Primero guarda el examen en borrador y ponle preguntas. Después publícalo.");
  }
  const last = await tx.quiz.findFirst({
    where: { courseId },
    orderBy: [{ position: "desc" }, { id: "desc" }],
    select: { id: true, title: true, status: true, position: true, _count: { select: { questions: true } } }
  });
  // Un doble toque manda lo mismo dos veces.
  if (last?.title === quiz.title && last.status === "DRAFT" && last._count.questions === 0) {
    return last.id;
  }
  const created = await tx.quiz.create({
    data: {
      ...newExam(settings),
      ...quizData(changes),
      title: quiz.title,
      courseId,
      slug: newSlug(quiz.title),
      position: (last?.position ?? 0) + 1
    },
    select: { id: true }
  });
  return created.id;
}

const rulesSelect = {
  title: true,
  status: true,
  timeLimitSec: true,
  passingScorePercent: true,
  maxAttempts: true,
  lockOnFail: true
} satisfies Prisma.QuizSelect;
type Rules = Prisma.QuizGetPayload<{ select: typeof rulesSelect }>;

/** Las reglas que deciden quién aprueba, dichas para la bitácora. */
function describeRules(quiz: Rules): Array<{ label: string; text: string }> {
  const minutes = minutesOf(quiz.timeLimitSec);
  const attempts = quiz.maxAttempts ? plural(quiz.maxAttempts, "intento", "intentos") : "intentos sin límite";
  return [
    { label: "Mínimo para aprobar", text: percentText(normalizePassingPercent(numberOrNull(quiz.passingScorePercent))) },
    { label: "Tiempo", text: minutes ? plural(minutes, "minuto", "minutos") : "sin límite" },
    { label: "Al reprobar", text: quiz.lockOnFail ? "se cierra hasta que lo refuercen" : attempts }
  ];
}

/** Regresa lo que vale la pena anotar: si se publicó o se retiró y con qué reglas quedó. */
export async function changeQuiz(
  tx: Db,
  input: { course: OpenedCourse; quizId: string; changes: QuizChanges & { status?: "DRAFT" | "PUBLISHED" }; now: Date }
): Promise<string[]> {
  const { course, quizId, now } = input;
  const { status, ...changes } = input.changes;
  const before = await tx.quiz.findUnique({ where: { id: quizId }, select: rulesSelect });
  if (!before) {
    throw notFound("Ese examen ya no existe.");
  }
  const moved = status !== undefined && status !== before.status;
  if (moved && status === "PUBLISHED") {
    await assertComplete(tx, quizId);
  }
  const after = await tx.quiz.update({
    where: { id: quizId },
    data: { ...quizData(changes), ...(moved ? { status } : {}) },
    select: rulesSelect
  });
  if (moved) {
    await recalculate(tx, { courseId: course.id, now });
  }

  const old = describeRules(before);
  const rules = changed(describeRules(after).map(({ label, text }, index) => ({ label, before: old[index]!.text, after: text })));
  const name = `examen "${after.title}" de "${course.title}"`;
  return [
    ...(moved ? [status === "PUBLISHED" ? `Publicó el ${name}.` : `Regresó a borrador el ${name}.`] : []),
    ...(rules.length > 0 ? [`Cambió las reglas del ${name}. ${changesText(rules)}`] : [])
  ];
}

/** 409 con lo que le falta a cada pregunta, para llevar a quien lo arma directo a corregirla. */
async function assertComplete(tx: Db, quizId: string): Promise<void> {
  const questions = await tx.question.findMany({
    where: { quizId, archivedAt: null },
    orderBy: { position: "asc" },
    select: {
      id: true,
      type: true,
      prompt: true,
      points: true,
      options: { select: { label: true, gapMatch: true, isCorrect: true } }
    }
  });
  if (questions.length === 0) {
    throw incomplete("El examen todavía no tiene preguntas. Agrega al menos una para publicarlo.");
  }
  const broken = questions.flatMap((question, index) => {
    const problem = questionProblem(question);
    return problem ? [{ id: question.id, number: String(index + 1), problem }] : [];
  });
  if (broken.length > 0) {
    const [first] = broken;
    const what =
      broken.length === 1
        ? `Revisa la pregunta ${first!.number}. ${first!.problem}`
        : `Revisa las preguntas ${listText(broken.map((item) => item.number), 8)}.`;
    throw incomplete(`Todavía no se puede publicar. ${what}`, Object.fromEntries(broken.map((item) => [item.id, item.problem])));
  }
}

/**
 * Quita un examen. Si alguien ya lo presentó se archiva, para no perder sus resultados.
 * Regresa las imágenes que usaba, por si ya nadie las necesita, y qué anotar.
 */
export async function removeQuiz(
  tx: Db,
  input: { course: OpenedCourse; quizId: string; now: Date }
): Promise<{ files: string[]; summary: string | null }> {
  const { course, quizId, now } = input;
  // Que nadie empiece un intento mientras se cuenta: se iría con el examen.
  await tx.$executeRaw`SELECT id FROM "Quiz" WHERE id = ${quizId} FOR UPDATE`;
  const quiz = await tx.quiz.findUnique({
    where: { id: quizId },
    select: { title: true, status: true, questions: { where: { imageAssetId: { not: null } }, select: { imageAssetId: true } } }
  });
  if (!quiz) {
    throw notFound("Ese examen ya no existe.");
  }
  const name = `examen "${quiz.title}" de "${course.title}"`;
  const attempts = await tx.quizAttempt.count({ where: { quizId, preview: false } });
  if (attempts === 0) {
    await tx.quiz.delete({ where: { id: quizId } });
    await recalculate(tx, { courseId: course.id, now });
    return { files: quiz.questions.flatMap((question) => question.imageAssetId ?? []), summary: `Borró el ${name}.` };
  }
  if (quiz.status === "ARCHIVED") {
    return { files: [], summary: null };
  }
  await tx.quiz.update({ where: { id: quizId }, data: { status: "ARCHIVED" } });
  await recalculate(tx, { courseId: course.id, now });
  return { files: [], summary: `Archivó el ${name}, que ya tenía ${plural(attempts, "intento", "intentos")}.` };
}
