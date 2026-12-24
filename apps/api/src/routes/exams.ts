/** Presentar un examen y ver el resultado. Contrato, sección 7. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ExamAttempt, ExamIntro, ExamResult, SavedAnswers } from "../contract.js";
import { authenticate } from "../lib/auth.js";
import { assertOpen, examIntro, findAttempt, openAttempt, saveAnswers, serveAttempt } from "../lib/exam-attempt.js";
import { closeAttempt, isOver } from "../lib/exam-closing.js";
import { examResult } from "../lib/exam-result.js";
import { answersInput } from "../lib/exam-seal.js";
import { forbidden, idParams, parse, previewQuery } from "../lib/http.js";

const startInput = z.object({ quizId: z.string().min(1).max(60), preview: z.boolean().default(false) });
/** Es una seña para quien revisa. Pasado cierto punto da igual cuántas fueron. */
const leftCount = z.number().int().min(0).transform((count) => Math.min(count, 999)).default(0);
const saveInput = z.object({ answers: answersInput, leftCount });
const submitInput = z.object({ answers: answersInput.default([]), leftCount });

const NOT_YOURS = "Este examen solo lo puede contestar quien lo está presentando.";

export async function registerExamRoutes(server: FastifyInstance) {
  server.get("/quizzes/:id/intro", async (request): Promise<ExamIntro> => {
    const auth = await authenticate(request);
    const { id } = parse(idParams, request.params);
    const { preview } = parse(previewQuery, request.query);
    return examIntro(auth, { quizId: id, preview: preview === "1" }, new Date());
  });

  server.post("/quizzes/attempts", async (request, reply): Promise<ExamAttempt> => {
    const now = new Date();
    const auth = await authenticate(request);
    const attemptId = await openAttempt(auth, parse(startInput, request.body), now);
    reply.code(201);
    return serveAttempt(attemptId, now);
  });

  server.get("/quizzes/attempts/:id", async (request): Promise<ExamAttempt> => {
    const now = new Date();
    const auth = await authenticate(request);
    const attempt = await findAttempt(auth, parse(idParams, request.params).id);
    await assertOpen(attempt, now);
    return serveAttempt(attempt.id, now);
  });

  server.put("/quizzes/attempts/:id/answers", async (request): Promise<SavedAnswers> => {
    // La hora cuenta desde que llegó, no desde que le tocó su turno.
    const now = new Date();
    const auth = await authenticate(request);
    const { id } = parse(idParams, request.params);
    const input = parse(saveInput, request.body);
    const attempt = await findAttempt(auth, id);
    if (!attempt.mine) {
      throw forbidden(NOT_YOURS);
    }
    await assertOpen(attempt, now);
    return saveAnswers(id, input, now);
  });

  server.post("/quizzes/attempts/:id/submit", async (request): Promise<ExamResult> => {
    const now = new Date();
    const auth = await authenticate(request);
    const { id } = parse(idParams, request.params);
    const handedIn = parse(submitInput, request.body ?? {});
    const attempt = await findAttempt(auth, id);
    if (!attempt.mine) {
      throw forbidden(NOT_YOURS);
    }
    if (attempt.status === "IN_PROGRESS") {
      await closeAttempt({ attemptId: id, handedIn, now });
    }
    return examResult(id, true, now);
  });

  server.get("/quizzes/attempts/:id/result", async (request): Promise<ExamResult> => {
    const now = new Date();
    const auth = await authenticate(request);
    const attempt = await findAttempt(auth, parse(idParams, request.params).id);
    if (attempt.status === "IN_PROGRESS" && isOver(attempt.dueAt, now)) {
      await closeAttempt({ attemptId: attempt.id, now });
    }
    return examResult(attempt.id, attempt.mine, now);
  });
}
