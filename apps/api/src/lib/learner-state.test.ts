import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { courseLocks, examCard, examCards, examState, type ExamFacts } from "./learner-state.js";

const ready: ExamFacts = {
  enrollment: { status: "ACTIVE", trainedAt: null },
  coursePublished: true,
  requiresSession: false,
  lock: { locked: false, lockReason: null },
  lessonsTotal: 2,
  lessonsDone: 2,
  questions: 5,
  timed: true,
  lockOnFail: false,
  maxAttempts: 3,
  used: 0,
  open: false,
  passedWith: null,
  released: 0,
  pending: null
};

test("cada estado del examen dice por qué y cuántos intentos quedan", () => {
  const state = (facts: Partial<ExamFacts>) => examState({ ...ready, ...facts });

  assert.deepEqual(state({}), { state: "READY", stateText: "Preséntalo cuando te sientas listo. Te quedan 3 intentos.", attemptsLeft: 3 });
  assert.deepEqual(state({ used: 2 }).stateText, "Preséntalo cuando te sientas listo. Te queda 1 intento.");
  assert.equal(state({ maxAttempts: null, used: 40 }).attemptsLeft, null);
  assert.equal(state({ enrollment: null }).state, "UNAVAILABLE");
  assert.equal(state({ enrollment: { status: "SUSPENDED", trainedAt: null } }).state, "PAUSED");
  assert.equal(state({ enrollment: { status: "COMPLETED", trainedAt: null } }).state, "UNAVAILABLE");
  assert.equal(state({ coursePublished: false }).state, "UNAVAILABLE");
  assert.equal(state({ questions: 0 }).state, "UNAVAILABLE");
  assert.equal(state({ lock: { locked: true, lockReason: "Completa antes otro." } }).stateText, "Completa antes otro.");
  assert.equal(state({ lessonsDone: 1 }).stateText, "Se abre al terminar la clase que te falta.");
  assert.equal(state({ lessonsDone: 0 }).stateText, "Se abre al terminar las 2 clases que te faltan.");
  assert.equal(state({ requiresSession: true }).state, "LOCKED_SESSION");
  assert.equal(state({ requiresSession: true, enrollment: { status: "ACTIVE", trainedAt: new Date() } }).state, "READY");
  assert.equal(state({ passedWith: 92.5 }).stateText, "Aprobado con 92.5 %.");

  // Agotó los intentos, y cada liberación le abre uno más.
  assert.equal(state({ used: 3 }).state, "NO_ATTEMPTS");
  assert.equal(state({ used: 1, maxAttempts: 1 }).stateText, "Ya usaste tu único intento. Pídele a tu supervisor que te abra otro.");
  assert.deepEqual([state({ used: 3, released: 1 }).state, state({ used: 3, released: 1 }).attemptsLeft], ["READY", 1]);
  assert.equal(state({ used: 4, released: 1 }).state, "NO_ATTEMPTS");

  // Si al reprobar se cierra, manda el refuerzo y no el número de intentos.
  assert.equal(state({ lockOnFail: true, used: 9 }).attemptsLeft, 1);
  assert.equal(state({ lockOnFail: true, used: 1, pending: { scheduledFor: null } }).state, "REINFORCEMENT");
  assert.equal(state({ lockOnFail: true, used: 1, pending: { scheduledFor: null } }).attemptsLeft, 0);
  assert.equal(
    state({ lockOnFail: true, used: 1, pending: { scheduledFor: new Date("2026-12-24T23:30:00Z") } }).stateText,
    "Cerrado hasta tu refuerzo, programado para el 24 de diciembre a las 5:30 p.m."
  );

  // Lo que ya empezó se puede terminar aunque pausen el curso o lo retiren.
  assert.equal(state({ open: true, coursePublished: false, enrollment: { status: "SUSPENDED", trainedAt: null } }).state, "IN_PROGRESS");
  assert.match(state({ open: true, timed: false }).stateText, /Sigue donde te quedaste/);
});

const app = await startApp();
if (app) {
  test("los exámenes salen con los intentos de la vuelta actual y sin preguntas retiradas", async () => {
    const guard = await app.user();
    const course = await app.course({ lessons: 1 });
    const quiz = await app.quiz(course.id, { questions: 4, maxAttempts: 2, questionsPerAttempt: 10 });
    await app.quiz(course.id, { status: "DRAFT" });
    await app.enroll(guard.id, course.id, { cycle: 2 });
    await app.prisma.question.update({ where: { id: quiz.questionIds[0]! }, data: { archivedAt: new Date(), position: 2_000_001 } });

    // De la vuelta anterior: no cuenta.
    await app.prisma.quizAttempt.create({ data: { quizId: quiz.id, userId: guard.id, cycle: 1, status: "PASSED", scorePercent: 100 } });
    let card = await examCard(app.prisma, { userId: guard.id, quizId: quiz.id });
    assert.equal(card?.state, "LOCKED_LESSONS");
    assert.equal(card?.questions, 3);
    assert.equal(card?.minutes, 10);
    assert.equal(card?.attemptsUsed, 0);

    await app.prisma.lessonProgress.create({ data: { userId: guard.id, lessonId: course.lessonIds[0]!, completedAt: new Date() } });
    const failed = await app.prisma.quizAttempt.create({
      data: { quizId: quiz.id, userId: guard.id, cycle: 2, status: "FAILED", scorePercent: 60, passingPercent: 80 }
    });
    // La vista previa de quien arma el curso no gasta intentos.
    await app.prisma.quizAttempt.create({ data: { quizId: quiz.id, userId: guard.id, cycle: 2, status: "FAILED", scorePercent: 0, preview: true } });
    card = await examCard(app.prisma, { userId: guard.id, quizId: quiz.id });
    assert.deepEqual(
      [card?.state, card?.attemptsUsed, card?.attemptsLeft, card?.bestScore, card?.lastAttemptId],
      ["READY", 1, 1, 60, failed.id]
    );

    const cards = (await examCards(app.prisma, { userId: guard.id, courseIds: [course.id] })).get(course.id)!;
    assert.equal(cards.length, 1, "los borradores no los ve el colaborador");
    const preview = (await examCards(app.prisma, { userId: guard.id, courseIds: [course.id], preview: true })).get(course.id)!;
    assert.equal(preview.length, 2);
    assert.ok(preview.every((item) => item.state === "READY"));
  });

  test("en un examen importado, cero intentos y cero minutos quieren decir sin límite", async () => {
    const guard = await app.user();
    const course = await app.course({ lessons: 0 });
    const quiz = await app.quiz(course.id, { maxAttempts: 0, timeLimitSec: 0 });
    await app.enroll(guard.id, course.id);
    const card = await examCard(app.prisma, { userId: guard.id, quizId: quiz.id });
    assert.deepEqual([card?.state, card?.attemptsLeft, card?.minutes], ["READY", null, null]);
  });

  test("un curso que pide otro se abre al acreditarlo y no se vuelve a cerrar si vence", async () => {
    const guard = await app.user();
    const [first, second] = [await app.course({ title: "Básico" }), await app.course()];
    await app.prisma.coursePrerequisite.create({ data: { courseId: second.id, requiresId: first.id } });
    const lock = async () => (await courseLocks(app.prisma, { userId: guard.id, courseIds: [first.id, second.id] })).get(second.id)!;
    assert.match((await lock()).lockReason ?? "", /Básico/);

    const enrollment = await app.enroll(guard.id, first.id);
    assert.equal((await lock()).locked, true);
    await app.prisma.enrollment.update({
      where: { id: enrollment.id },
      data: { status: "ACTIVE", cycle: 2, accreditedAt: new Date("2025-01-01"), accreditedUntil: new Date("2026-01-01") }
    });
    assert.equal((await lock()).locked, false);
  });
}
