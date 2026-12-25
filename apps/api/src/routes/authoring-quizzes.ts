/** Armar exámenes y ver cómo le va a la gente en cada pregunta. Contrato, sección 9. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AttemptReview, BulkQuestions, CourseEditor, QuizEditor, QuizStats } from "../contract.js";
import { reviewAttempt } from "../lib/attempt-review.js";
import { authorize, authorizeStaff, type AuthContext } from "../lib/auth.js";
import { courseEditor, courseOf, editCourse } from "../lib/course-editor.js";
import { logCourse } from "../lib/course-life.js";
import { TITLE_MAX } from "../lib/course-structure.js";
import { findAttempt } from "../lib/exam-attempt.js";
import { blankToNull } from "../lib/fields.js";
import { conflict, idParams, notFound, parse } from "../lib/http.js";
import type { Db } from "../lib/notify.js";
import { readQuestions } from "../lib/question-import.js";
import { QUESTION_LIMITS } from "../lib/question-options.js";
import { addQuiz, changeQuiz, removeQuiz } from "../lib/quiz-changes.js";
import { quizEditor } from "../lib/quiz-editor.js";
import {
  addManyQuestions,
  addQuestion,
  changeQuestion,
  copyQuestion,
  orderQuestions,
  removeQuestion,
  type EditedQuiz
} from "../lib/quiz-questions.js";
import { quizStats } from "../lib/quiz-stats.js";
import { canSeeCourseResults } from "../lib/scope.js";
import { getSettings } from "../lib/settings.js";
import { removeUnusedAssets } from "../lib/uploads.js";
import { attemptRow, attemptSelect, personRef, personSelect } from "../lib/views.js";

const id = z.string().min(1).max(60);
const title = z.string().trim().min(1).max(TITLE_MAX);

// Lo que no se diga de un examen nuevo sale de los ajustes de la plataforma.
const newQuiz = z.object({
  title,
  instructions: blankToNull(5000).exactOptional(),
  status: z.enum(["DRAFT", "PUBLISHED"]).exactOptional(),
  // Con decimales: noventa segundos es 1.5. Cero es sin límite.
  timeLimitMin: z.number().min(0).max(600).nullable().exactOptional(),
  passingPercent: z.number().min(1).max(100).exactOptional(),
  maxAttempts: z.number().int().min(1).max(50).nullable().exactOptional(),
  lockOnFail: z.boolean().exactOptional(),
  shuffle: z.boolean().exactOptional(),
  questionsPerAttempt: z.number().int().min(1).max(500).nullable().exactOptional(),
  feedback: z.enum(["TOPICS", "ERRORS", "FULL"]).exactOptional(),
  hideTimer: z.boolean().exactOptional()
});
const quizChanges = newQuiz.extend({ title: title.exactOptional() });

/** Puede venir incompleta: se guarda y se dice qué le falta. */
const newQuestion = z.object({
  type: z.enum(["SINGLE_CHOICE", "MULTIPLE_CHOICE", "TRUE_FALSE", "FILL_IN_THE_BLANK", "SHORT_TEXT", "MATCHING", "ORDERING"]),
  prompt: z.string().trim().max(QUESTION_LIMITS.prompt),
  description: blankToNull(QUESTION_LIMITS.note).exactOptional(),
  explanation: blankToNull(QUESTION_LIMITS.note).exactOptional(),
  topic: blankToNull(QUESTION_LIMITS.topic).exactOptional(),
  points: z.number().min(0).max(100).exactOptional(),
  imageAssetId: id.nullable().exactOptional(),
  options: z
    .array(
      z.object({
        id: z.string().max(60).exactOptional(),
        label: z.string().max(QUESTION_LIMITS.label),
        correct: z.boolean().exactOptional(),
        match: z
          .string()
          .max(QUESTION_LIMITS.label)
          .nullish()
          .transform((value) => value ?? "")
      })
    )
    .max(QUESTION_LIMITS.options)
});
const questionChanges = newQuestion.extend({
  type: newQuestion.shape.type.exactOptional(),
  prompt: newQuestion.shape.prompt.exactOptional(),
  options: newQuestion.shape.options.exactOptional()
});

const orderInput = z.object({ questionIds: z.array(id).max(500) });
const bulkInput = z.object({ text: z.string().trim().min(1).max(100_000), dryRun: z.boolean(), unfinished: z.boolean().default(false) });

const NO_QUIZ = "Ese examen ya no existe.";
const NO_QUESTION = "Esa pregunta ya no está en el examen.";

const courseOfQuiz = (auth: AuthContext, quizId: string) => courseOf(auth, { quizzes: { some: { id: quizId } } }, NO_QUIZ);

/** Un cambio a las preguntas de un examen. `find` lo busca por él mismo o por una de sus preguntas. */
async function editQuestions<T>(
  auth: AuthContext,
  find: Prisma.QuizWhereInput,
  missing: string,
  work: (tx: Db, quiz: EditedQuiz, now: Date) => Promise<T>
): Promise<{ quizId: string; result: T }> {
  const courseId = await courseOf(auth, { quizzes: { some: find } }, missing);
  return editCourse(auth, courseId, async (tx, _course, now) => {
    const quiz = await tx.quiz.findFirst({ where: find, select: { id: true, courseId: true, status: true } });
    if (!quiz) {
      throw notFound(missing);
    }
    return { quizId: quiz.id, result: await work(tx, quiz, now) };
  });
}

export async function registerAuthoringQuizRoutes(server: FastifyInstance) {
  // -------------------------------------------------------------------------
  // Exámenes
  // -------------------------------------------------------------------------

  server.post("/admin/courses/:id/quizzes", async (request, reply): Promise<QuizEditor> => {
    const auth = await authorizeStaff(request);
    const course = parse(idParams, request.params);
    const quiz = parse(newQuiz, request.body);
    const settings = await getSettings();
    const quizId = await editCourse(auth, course.id, (tx) => addQuiz(tx, { courseId: course.id, settings, quiz }));
    reply.code(201);
    return quizEditor(auth, quizId);
  });

  server.get("/admin/quizzes/:id", async (request): Promise<QuizEditor> => {
    const auth = await authorizeStaff(request);
    return quizEditor(auth, parse(idParams, request.params).id);
  });

  server.put("/admin/quizzes/:id", async (request): Promise<QuizEditor> => {
    const auth = await authorizeStaff(request);
    const quiz = parse(idParams, request.params);
    const changes = parse(quizChanges, request.body);
    const courseId = await courseOfQuiz(auth, quiz.id);
    const notes = await editCourse(auth, courseId, (tx, course) => changeQuiz(tx, { course, quizId: quiz.id, changes }));
    for (const note of notes) {
      await logCourse(auth, courseId, "COURSE_UPDATED", note);
    }
    return quizEditor(auth, quiz.id);
  });

  server.delete("/admin/quizzes/:id", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const quiz = parse(idParams, request.params);
    const courseId = await courseOfQuiz(auth, quiz.id);
    const { files, summary } = await editCourse(auth, courseId, (tx, course) => removeQuiz(tx, course, quiz.id));
    await removeUnusedAssets(files);
    if (summary) {
      await logCourse(auth, courseId, "COURSE_UPDATED", summary);
    }
    return courseEditor(auth, courseId);
  });

  // -------------------------------------------------------------------------
  // Preguntas
  // -------------------------------------------------------------------------

  server.post("/admin/quizzes/:id/questions", async (request, reply): Promise<QuizEditor> => {
    const auth = await authorizeStaff(request);
    const quiz = parse(idParams, request.params);
    const question = parse(newQuestion, request.body);
    await editQuestions(auth, quiz, NO_QUIZ, (tx, edited) => addQuestion(tx, auth, edited, question));
    reply.code(201);
    return quizEditor(auth, quiz.id);
  });

  server.put("/admin/questions/:id", async (request): Promise<QuizEditor> => {
    const auth = await authorizeStaff(request);
    const question = parse(idParams, request.params);
    const changes = parse(questionChanges, request.body);
    const { quizId, result: unused } = await editQuestions(auth, { questions: { some: question } }, NO_QUESTION, (tx, quiz) =>
      changeQuestion(tx, auth, { quiz, questionId: question.id, changes })
    );
    await removeUnusedAssets([unused]);
    return quizEditor(auth, quizId);
  });

  server.delete("/admin/questions/:id", async (request): Promise<QuizEditor> => {
    const auth = await authorizeStaff(request);
    const question = parse(idParams, request.params);
    const { quizId, result: unused } = await editQuestions(auth, { questions: { some: question } }, NO_QUESTION, (tx, quiz, now) =>
      removeQuestion(tx, quiz, question.id, now)
    );
    await removeUnusedAssets([unused]);
    return quizEditor(auth, quizId);
  });

  server.post("/admin/questions/:id/duplicate", async (request, reply): Promise<QuizEditor> => {
    const auth = await authorizeStaff(request);
    const question = parse(idParams, request.params);
    const { quizId } = await editQuestions(auth, { questions: { some: question } }, NO_QUESTION, (tx, quiz) =>
      copyQuestion(tx, quiz, question.id)
    );
    reply.code(201);
    return quizEditor(auth, quizId);
  });

  server.put("/admin/quizzes/:id/order", async (request): Promise<QuizEditor> => {
    const auth = await authorizeStaff(request);
    const quiz = parse(idParams, request.params);
    const { questionIds } = parse(orderInput, request.body);
    await editQuestions(auth, quiz, NO_QUIZ, (tx) => orderQuestions(tx, quiz.id, questionIds));
    return quizEditor(auth, quiz.id);
  });

  server.post("/admin/quizzes/:id/bulk", async (request): Promise<BulkQuestions> => {
    const auth = await authorizeStaff(request);
    const quiz = parse(idParams, request.params);
    const { text, dryRun, unfinished } = parse(bulkInput, request.body);
    const questions = readQuestions(text);
    if (dryRun) {
      await courseOfQuiz(auth, quiz.id);
      return { questions, added: 0, quiz: null };
    }
    const { result: added } = await editQuestions(auth, quiz, NO_QUIZ, (tx, { status }) => {
      // Ya publicado, una a medias le saldría a alguien en ese momento.
      const all = unfinished && status === "DRAFT";
      return addManyQuestions(tx, quiz.id, questions.flatMap(({ problem, ...question }) => (all || problem === null ? question : [])));
    });
    return { questions, added, quiz: await quizEditor(auth, quiz.id) };
  });

  // -------------------------------------------------------------------------
  // Cómo le va a la gente
  // -------------------------------------------------------------------------

  server.get("/admin/quizzes/:id/stats", async (request): Promise<QuizStats> => {
    const auth = await authorizeStaff(request);
    return quizStats(auth, parse(idParams, request.params).id);
  });

  server.get("/admin/attempts/:id", async (request): Promise<AttemptReview> => {
    const auth = await authorize(request, "PEOPLE_VIEW", "TRAINING_RELEASE");
    const { id: attemptId, mine, status } = await findAttempt(auth, parse(idParams, request.params).id);
    const attempt = await getPrisma().quizAttempt.findUniqueOrThrow({
      where: { id: attemptId },
      select: {
        ...attemptSelect,
        quiz: { select: { ...attemptSelect.quiz.select, course: { select: { title: true, teacherId: true } } } },
        user: { select: { ...personSelect, employeeCode: true } }
      }
    });
    // Aquí salen las respuestas correctas. Quien lo presentó ve lo que le toca en su resultado.
    if (mine && !canSeeCourseResults(auth, attempt.quiz.course)) {
      throw notFound("No encontramos ese intento.");
    }
    if (status === "IN_PROGRESS") {
      throw conflict("Todavía lo está presentando. Sus respuestas se pueden revisar cuando lo entregue.", "IN_PROGRESS");
    }
    const questions = await reviewAttempt(attemptId);
    return {
      ...attemptRow(attempt),
      person: { ...personRef(attempt.user), employeeCode: attempt.user.employeeCode },
      questions: questions.map(({ type: _type, answered: _answered, ...question }) => question)
    };
  });
}
