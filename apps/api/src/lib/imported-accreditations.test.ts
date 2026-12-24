import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { reopenUnproven, unprovenAccreditations } from "./imported-accreditations.js";
import { prepareData } from "./startup.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const old = new Date("2026-05-02T16:00:00Z");
  let next = 1;
  /** Como la dejaba la importación: terminada al 100 % aunque solo estuviera inscrita. */
  const imported = async (name: string, courseId: string, data = {}) => {
    const user = await app.user({ name });
    await app.enroll(user.id, courseId, {
      status: "COMPLETED",
      progressPercent: 100,
      completedAt: old,
      sourceSystem: "wordpress",
      sourceId: String(next++),
      ...data
    });
    return user;
  };

  test("regresa a en curso solo a quien no tiene nada que respalde su acreditación", async () => {
    const course = await app.course({ title: "Con examen" });
    const quiz = await app.quiz(course.id);
    const plain = await app.course({ title: "Solo clases" });
    const empty = await prisma.course.create({ data: { title: "Sin contenido", slug: "sin-contenido" } });
    const [first] = course.lessonIds as [string];

    const nothing = await imported("Nada", course.id);
    const failed = await imported("Reprobado", course.id);
    const passed = await imported("Aprobado", course.id);
    const papers = await imported("Con constancia", course.id);
    const watched = await imported("Vio todo", plain.id);
    await imported("Curso vacío", empty.id);
    const own = await app.user({ name: "De la plataforma nueva" });
    await app.enroll(own.id, course.id, { status: "COMPLETED", progressPercent: 100, completedAt: old });

    await prisma.lessonProgress.create({ data: { userId: failed.id, lessonId: first, completedAt: old } });
    await prisma.quizAttempt.createMany({
      data: [
        { quizId: quiz.id, userId: failed.id, status: "FAILED", scorePercent: 40, startedAt: old, submittedAt: old },
        { quizId: quiz.id, userId: passed.id, status: "PASSED", scorePercent: 90, startedAt: old, submittedAt: old }
      ]
    });
    await prisma.certificate.create({
      data: { userId: papers.id, courseId: course.id, folio: "WP-1", verificationCode: "wp-1", pdfStorageKey: "", issuedAt: old }
    });
    await prisma.lessonProgress.createMany({
      data: plain.lessonIds.map((lessonId) => ({ userId: watched.id, lessonId, completedAt: old }))
    });
    await prepareData();

    assert.deepEqual(
      (await unprovenAccreditations()).map((row) => [row.personName, row.lessonsDone, row.bestScore]),
      [
        ["Nada", 0, null],
        ["Reprobado", 1, 40]
      ]
    );
    assert.equal(await prisma.enrollment.count({ where: { status: "ACTIVE" } }), 0, "revisar no cambia nada");

    assert.equal((await reopenUnproven()).length, 2);
    const open = await prisma.enrollment.findMany({ where: { status: "ACTIVE" }, orderBy: { progressPercent: "asc" } });
    assert.deepEqual(
      open.map((row) => [row.userId, Number(row.progressPercent), row.completedAt, row.accreditedAt, row.expiresAt]),
      [
        [nothing.id, 0, null, null, null],
        [failed.id, Math.round(10_000 / (course.lessonIds.length + 1)) / 100, null, null, null]
      ]
    );
    assert.equal(await prisma.enrollment.count({ where: { status: "COMPLETED" } }), 5);
    assert.equal(await prisma.notification.count(), 0);
    assert.equal((await reopenUnproven()).length, 0, "la segunda vez ya no hay nada que corregir");
    assert.equal(await prisma.auditEvent.count({ where: { action: "ENROLLMENT_BULK_UPDATED" } }), 1);
  });
}
