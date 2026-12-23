import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { reviewAttempt } from "./attempt-review.js";
import { mergeTopics, readTopics, topicScores } from "./topics.js";

test("el resultado por tema suma aciertos y nunca redondea a favor", () => {
  const topics = topicScores([
    { topic: "Bitácora", correct: true },
    { topic: "bitácora ", correct: false },
    { topic: "Bitácora", correct: true },
    { topic: null, correct: true }
  ]);
  assert.deepEqual(topics.find((item) => item.topic === "Bitácora"), { topic: "Bitácora", correct: 2, total: 3, percent: 66 });
  const merged = mergeTopics([topics, topics]);
  assert.equal(merged.find((item) => item.topic === "Bitácora")!.total, 6);
  assert.deepEqual(readTopics("basura"), []);
});

const app = await startApp();
if (app) {
  test("enseña lo que se contestó en la plataforma anterior y en la de hoy", async () => {
    const guard = await app.user();
    const course = await app.course();
    const quiz = await app.quiz(course.id, { questions: 3 });
    const [one, two, three] = quiz.questionIds as [string, string, string];
    const attempt = await app.prisma.quizAttempt.create({
      data: { quizId: quiz.id, userId: guard.id, status: "FAILED", scorePercent: 33.33, submittedAt: new Date() }
    });
    const option = quiz.right(one).selectedOptionIds[0]!;
    // La plataforma anterior guardaba el número que tenía allá cada opción.
    await app.prisma.questionOption.update({ where: { id: quiz.wrong(two).selectedOptionIds[0]! }, data: { sourceId: "555" } });
    await app.prisma.quizAnswer.createMany({
      data: [
        { attemptId: attempt.id, questionId: one, response: { questionId: one, selectedOptionIds: [option], isCorrect: true, score: 1 }, score: 1 },
        { attemptId: attempt.id, questionId: two, response: { sourceId: "77", givenAnswer: 'a:1:{i:0;s:3:"555";}', isCorrect: false }, score: 0 }
      ]
    });
    const questions = await reviewAttempt(attempt.id);
    assert.deepEqual(
      questions.map((item) => [item.id, item.correct, item.answered, item.expected]),
      [
        [one, true, true, "Correcta"],
        [two, false, true, "Correcta"],
        [three, false, false, "Correcta"]
      ]
    );
    assert.equal(questions[0]!.given, "Correcta");
    assert.equal(questions[1]!.given, "Falsa uno");
  });
}
