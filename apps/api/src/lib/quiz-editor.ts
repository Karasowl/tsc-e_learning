/** Un examen como lo ve quien lo arma: sus reglas, sus preguntas y qué le falta a cada una. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { QuestionEditor, QuestionType, QuizEditor } from "../contract.js";
import { assetLinkSelect, optionalAssetUrl } from "./asset-urls.js";
import type { AuthContext } from "./auth.js";
import { questionProblem } from "./course-check.js";
import { minutesOf } from "./course-editor.js";
import { RANDOM_ORDER } from "./exam-seal.js";
import { countGaps, type GradingQuestionType } from "./grading.js";
import { notFound } from "./http.js";
import { feedbackOf } from "./quiz-rules.js";
import { withoutTags } from "./rich-text.js";
import { normalizePassingPercent } from "./rules-snapshot.js";
import { canEditCourse, canSeeCourseResults } from "./scope.js";
import { normalizeText } from "./search.js";
import { numberOrNull } from "./views.js";

export const questionSelect = {
  id: true,
  type: true,
  prompt: true,
  description: true,
  explanation: true,
  topic: true,
  points: true,
  imageAssetId: true,
  imageAsset: { select: assetLinkSelect },
  options: {
    orderBy: { position: "asc" },
    select: { id: true, label: true, gapMatch: true, isCorrect: true }
  }
} satisfies Prisma.QuestionSelect;
export type QuestionData = Prisma.QuestionGetPayload<{ select: typeof questionSelect }>;

const readable = (text: string | null): string | null => (text && withoutTags(text)) || null;

/** Las preguntas abiertas de antes no se califican solas. Se enseñan como la que más se les parece. */
export const editableType = (type: GradingQuestionType): QuestionType => (type === "OPEN_ENDED" ? "SHORT_TEXT" : type);

/** Las opciones como se editan. `cleanOptions` hace el camino de regreso. */
export function shownOptions(question: Pick<QuestionData, "type" | "prompt" | "options">): QuestionEditor["options"] {
  const { prompt, options } = question;
  const type = editableType(question.type);
  switch (type) {
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE":
    case "TRUE_FALSE":
      return options.map(({ id, label, isCorrect }) => ({ id, label: withoutTags(label), correct: isCorrect, match: null }));
    case "MATCHING":
      return options.map(({ id, label, gapMatch }) => ({ id, label: withoutTags(label), correct: true, match: gapMatch }));
    case "ORDERING":
      return options.map(({ id, label }) => ({ id, label: withoutTags(label), correct: true, match: null }));
    case "SHORT_TEXT":
    case "FILL_IN_THE_BLANK": {
      const oneAnswer = countGaps(prompt) < 2;
      // Si hay marcadas, solo esas se aceptan. En lo importado, lo que va en el hueco viene aparte.
      const marked = oneAnswer ? options.filter((option) => option.isCorrect) : [];
      return (marked.length > 0 ? marked : options).map(({ id, label, gapMatch }) => ({
        id,
        label: withoutTags((oneAnswer && gapMatch?.trim()) || label),
        correct: true,
        match: null
      }));
    }
  }
}

function questionEditor(question: QuestionData): QuestionEditor {
  return {
    id: question.id,
    type: editableType(question.type),
    prompt: withoutTags(question.prompt),
    description: readable(question.description),
    explanation: readable(question.explanation),
    topic: question.topic,
    points: Number(question.points),
    imageAssetId: question.imageAssetId,
    imageUrl: optionalAssetUrl(question.imageAsset),
    options: shownOptions(question),
    problem: questionProblem({ ...question, points: Number(question.points) })
  };
}

export async function quizEditor(auth: AuthContext, quizId: string): Promise<QuizEditor> {
  const prisma = getPrisma();
  const [quiz, siblings] = await Promise.all([
    prisma.quiz.findUnique({
      where: { id: quizId },
      select: {
        id: true,
        courseId: true,
        title: true,
        instructions: true,
        status: true,
        timeLimitSec: true,
        passingScorePercent: true,
        maxAttempts: true,
        lockOnFail: true,
        questionsOrder: true,
        questionsPerAttempt: true,
        feedbackMode: true,
        hideTimeDisplay: true,
        course: { select: { title: true, teacherId: true, status: true } },
        questions: { where: { archivedAt: null }, orderBy: { position: "asc" }, select: questionSelect },
        _count: { select: { attempts: { where: { preview: false, status: { not: "VOIDED" } } } } }
      }
    }),
    // Un tema escrito igual en los exámenes del curso junta sus resultados.
    prisma.question.findMany({
      where: { archivedAt: null, topic: { not: null }, quiz: { status: { not: "ARCHIVED" }, course: { quizzes: { some: { id: quizId } } } } },
      distinct: ["topic"],
      select: { topic: true }
    })
  ]);
  if (!quiz || !canSeeCourseResults(auth, quiz.course)) {
    throw notFound("No encontramos ese examen.");
  }
  return {
    id: quiz.id,
    courseId: quiz.courseId,
    courseTitle: quiz.course.title,
    title: quiz.title,
    instructions: readable(quiz.instructions),
    status: quiz.status,
    timeLimitMin: minutesOf(quiz.timeLimitSec),
    passingPercent: normalizePassingPercent(numberOrNull(quiz.passingScorePercent)),
    // Antes, cero quería decir sin límite.
    maxAttempts: quiz.maxAttempts || null,
    lockOnFail: quiz.lockOnFail,
    shuffle: quiz.questionsOrder === RANDOM_ORDER,
    questionsPerAttempt: quiz.questionsPerAttempt,
    feedback: feedbackOf(quiz.feedbackMode),
    hideTimer: quiz.hideTimeDisplay,
    questions: quiz.questions.map(questionEditor),
    topics: topicsIn([...quiz.questions, ...siblings]),
    attempts: quiz._count.attempts,
    canEdit: canEditCourse(auth, quiz.course)
  };
}

/** Para sugerirlos al escribir. "Radio" y "radio " son el mismo tema. */
function topicsIn(questions: Array<{ topic: string | null }>): string[] {
  const topics = new Map<string, string>();
  for (const { topic } of questions) {
    if (topic?.trim() && !topics.has(normalizeText(topic))) {
      topics.set(normalizeText(topic), topic.trim());
    }
  }
  return [...topics.values()].sort((a, b) => a.localeCompare(b, "es"));
}
