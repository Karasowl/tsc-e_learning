/** Lo que puede hacer quien ya acreditó: renovar y opinar. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { CourseDetail, LearnerHome } from "../contract.js";
import { formatLongDate } from "../lib/time.js";
import { startApp, type TestUser } from "../test/harness.js";

const day = (days: number) => new Date(Date.now() + days * 86_400_000);

const app = await startApp();
if (app) {
  const { prisma } = app;
  const home = async (user: TestUser): Promise<LearnerHome> => (await app.as(user).get("/me/home")).body;
  const detail = async (user: TestUser, courseId: string): Promise<CourseDetail> =>
    (await app.as(user).get(`/courses/${courseId}`)).body;

  test("renovar abre una sola vuelta, a su tiempo, sin perder lo acreditado ni las clases de consulta", async () => {
    const guard = await app.user();
    const course = await app.course({ title: "Primeros auxilios", certificateValidityMonths: 12, defaultDueDays: 5 });
    const accredited = { status: "COMPLETED", progressPercent: 100, accreditedAt: day(-345), completedAt: day(-345) } as const;
    await app.enroll(guard.id, course.id, { ...accredited, accreditedUntil: day(90) });
    await prisma.lessonProgress.createMany({
      data: course.lessonIds.map((lessonId) => ({ userId: guard.id, lessonId, completedAt: day(-345), lastSeenAt: day(-345) }))
    });
    const renew = () => app.as(guard).post(`/courses/${course.id}/renew`);
    const early = await renew();
    assert.deepEqual([early.status, early.body.code], [409, "NOT_RENEWABLE"]);
    assert.equal(early.body.error, `Todavía no hace falta. Podrás renovar este curso desde el ${formatLongDate(day(60))}.`);

    const until = day(20);
    await prisma.enrollment.updateMany({ where: { userId: guard.id }, data: { accreditedUntil: until } });
    const soon = await home(guard);
    assert.deepEqual(soon.expiring.map((item) => [item.title, item.daysLeft]), [["Primeros auxilios", 20]]);
    assert.deepEqual([soon.next?.label, soon.next?.tone], ["Renovar el curso", "WARN"]);
    assert.equal(soon.next?.detail, `Tu acreditación vence el ${formatLongDate(day(20))}. Renuévala con tiempo.`);

    const answers = await Promise.all([renew(), renew()]);
    assert.deepEqual(answers.map((item) => item.status), [200, 200]);
    assert.equal((await renew()).status, 200);
    const { cycle, status, accreditedUntil } = await prisma.enrollment.findFirstOrThrow({ where: { userId: guard.id } });
    assert.deepEqual([cycle, status, accreditedUntil], [2, "ACTIVE", until]);
    assert.equal(await prisma.enrollmentCycle.count({ where: { userId: guard.id } }), 1);
    const card = await detail(guard, course.id);
    // Renovó con tiempo: su plazo no acaba antes que lo que ya tiene acreditado.
    assert.deepEqual([card.progressPercent, card.canRenew, card.daysLeft, card.next.label], [0, false, 20, "Empezar el curso"]);
    assert.equal((await home(guard)).summary.percent, 100);
    assert.equal((await app.as(guard).get(`/lessons/${course.lessonIds[1]}`)).status, 200);

    // Ya vencida corre prisa. Sin vencimiento, o sin acreditar, no hay nada que renovar.
    await prisma.enrollment.updateMany({ where: { userId: guard.id }, data: { ...accredited, accreditedUntil: day(-2) } });
    const expired = (await home(guard)).next!;
    assert.equal(expired.tone, "WARN");
    assert.equal(
      expired.detail,
      `Tu acreditación venció el ${formatLongDate(day(-2))}. Vuelve a tomar el curso para estar al día.`
    );
    await prisma.enrollment.updateMany({ where: { userId: guard.id }, data: { accreditedUntil: null } });
    assert.match((await renew()).body.error, /no vence/);
    await prisma.enrollment.updateMany({ where: { userId: guard.id }, data: { status: "ACTIVE", accreditedAt: null } });
    assert.match((await renew()).body.error, /^Todavía no acreditas este curso/);
  });

  test("el segundo toque en renovar no abre otra vuelta", async () => {
    const course = await app.course({ certificateValidityMonths: 12 });
    // Varias personas a la vez, para que los toques de verdad se crucen.
    const guards = await Promise.all(Array.from({ length: 8 }, () => app.user()));
    for (const guard of guards) {
      await app.enroll(guard.id, course.id, { status: "COMPLETED", accreditedAt: day(-360), accreditedUntil: day(5) });
    }
    const tap = () => Promise.all(guards.map((guard) => app.as(guard).post(`/courses/${course.id}/renew`)));
    const answers = await Promise.all([tap(), sleep(6).then(tap)]);
    assert.ok(answers.flat().every((item) => item.status === 200));
    assert.equal(await prisma.enrollment.count({ where: { courseId: course.id, cycle: 2, status: "ACTIVE" } }), guards.length);
    assert.equal(await prisma.enrollmentCycle.count({ where: { courseId: course.id } }), guards.length);
  });

  test("opina quien acreditó, una vez, y nadie ve el comentario de otro", async () => {
    const course = await app.course();
    const [ana, beto, carla, dora] = [await app.user(), await app.user(), await app.user(), await app.user()];
    const review = (user: TestUser, body: unknown) => app.as(user).post(`/courses/${course.id}/review`, body);
    for (const user of [ana, beto, dora]) {
      await app.enroll(user.id, course.id, { status: "COMPLETED", accreditedAt: day(-1) });
    }
    await app.enroll(carla.id, course.id);
    await prisma.courseReview.create({
      data: { courseId: course.id, authorName: "Opinión de antes", rating: 1, createdAt: day(-900) }
    });

    const early = await review(carla, { rating: 5 });
    assert.deepEqual([early.status, early.body.error], [403, "Podrás opinar de este curso cuando lo acredites."]);
    for (const rating of [undefined, 0, 6, 4.5]) {
      assert.equal((await review(ana, { rating })).status, 400);
    }
    assert.equal((await review(ana, { rating: 5, body: null })).status, 200);
    await Promise.all([review(ana, { rating: 4, body: "Muy claro" }), review(ana, { rating: 4, body: "Muy claro" })]);
    // Con pocas opiniones no hay promedio: diría qué puso cada quien.
    const { body: few } = await review(beto, { rating: 5, body: "  " });
    assert.deepEqual(few.review, { average: null, count: 0, mine: { rating: 5, body: null } });
    const { body: seen } = await review(dora, { rating: 5 });
    assert.deepEqual(seen.review, { average: 4.7, count: 3, mine: { rating: 5, body: null } });
    assert.ok(!JSON.stringify(await detail(carla, course.id)).includes("Muy claro"));
    assert.deepEqual((await detail(ana, course.id)).review.mine, { rating: 4, body: "Muy claro" });
  });
}
