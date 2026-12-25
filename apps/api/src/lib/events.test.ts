import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { accreditationsExpiring, certificateRevoked, coursesAssigned, deadlineSoon, deadlinesMissed, examGraded, sessionChanged } from "./events.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const now = new Date("2026-12-23T18:00:00Z");
  const noticesOf = (userId: string) =>
    prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { title: true, body: true, href: true } });

  test("a quien le asignan varios cursos le llega un solo aviso, y a TSC un solo correo", async () => {
    await prisma.notificationRule.create({ data: { eventType: "COURSE_ASSIGNED", recipients: ["rh@pruebas.local"], subject: "" } });
    const people = await Promise.all([app.user(), app.user(), app.user()]);
    // Todavía no puede entrar: su correo es el del enlace para activar la cuenta.
    await prisma.user.update({ where: { id: people[2]!.id }, data: { status: "INVITED" } });
    const courses = await Promise.all([app.course({ title: "Bitácora" }), app.course({ title: "Rondines" })]);
    await coursesAssigned(prisma, {
      userIds: people.map((person) => person.id),
      courses: courses.map((course) => ({ id: course.id, title: course.title, dueAt: null })),
      now
    });
    for (const person of people) {
      assert.equal((await noticesOf(person.id)).length, 1);
    }
    const staff = await prisma.notificationLog.findMany({ where: { sentTo: { has: "rh@pruebas.local" } } });
    assert.equal(staff.length, 1);
    // Cada correo va dirigido a una sola persona.
    const mails = await prisma.notificationLog.findMany();
    assert.equal(mails.length, 3);
    assert.ok(mails.every((mail) => mail.sentTo.length === 1));
  });

  test("al reprobar se dice qué falló, y se entera quien puede reforzar", async () => {
    const teacher = await app.user({ roles: ["TEACHER"] });
    const outsider = await app.user({ roles: ["TEACHER"] });
    const guard = await app.user({ name: "Ana Peña" });
    const course = await app.course({ title: "Control de accesos", teacherId: teacher.id });
    const quiz = await app.quiz(course.id);
    const attempt = await prisma.quizAttempt.create({ data: { quizId: quiz.id, userId: guard.id, status: "FAILED" } });
    await examGraded(prisma, {
      attemptId: attempt.id,
      userId: guard.id,
      courseId: course.id,
      courseTitle: course.title,
      quizTitle: quiz.title,
      passed: false,
      scorePercent: 60,
      passingPercent: 80,
      topics: [
        { topic: "Bitácora", correct: 0, total: 2, percent: 0 },
        { topic: "Rondines", correct: 3, total: 3, percent: 100 }
      ],
      reinforcementId: "refuerzo-1",
      completedCourse: false,
      automatic: false,
      now
    });
    // Quien presentó ya está viendo su resultado en la pantalla.
    assert.equal((await noticesOf(guard.id)).length, 0);
    const [staff] = await noticesOf(teacher.id);
    assert.match(`${staff?.title} ${staff?.body}`, /Ana Peña/);
    assert.match(`${staff?.title} ${staff?.body}`, /Bitácora/);
    assert.doesNotMatch(`${staff?.title} ${staff?.body}`, /Rondines/);
    assert.equal((await noticesOf(outsider.id)).length, 0);
  });

  test("los plazos se avisan juntos, y al personal una sola vez", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const [ana, beto] = await Promise.all([app.user(), app.user()]);
    const [one, two] = await Promise.all([app.course({ title: "Extintor" }), app.course({ title: "Evacuación" })]);
    const item = (userId: string, course: { id: string; title: string }) => ({ userId, courseId: course.id, courseTitle: course.title, dueAt: now });
    await deadlineSoon(prisma, { items: [item(ana.id, one), item(ana.id, two), item(beto.id, one)], daysLeft: 1, now });
    const [soon] = await noticesOf(ana.id);
    assert.equal((await noticesOf(ana.id)).length, 1);
    assert.match(`${soon!.title} ${soon!.body}`, /Mañana|2 cursos/);
    await deadlinesMissed(prisma, { items: [item(ana.id, one), item(beto.id, one)], now });
    assert.equal((await noticesOf(ana.id)).length, 2);
    const staff = await noticesOf(admin.id);
    assert.equal(staff.filter((notice) => /plazo/i.test(notice.title)).length, 1);
    await accreditationsExpiring(prisma, { items: [{ userId: ana.id, courseId: one.id, courseTitle: one.title, validUntil: now }], now });
    assert.match((await noticesOf(ana.id))[2]!.title, /por vencer/);
  });

  test("a quien le revocan una constancia se le dice cuál y por qué", async () => {
    const guard = await app.user();
    await certificateRevoked(prisma, {
      userId: guard.id,
      courseTitle: "Control de accesos",
      reason: "El nombre está mal escrito",
      certificate: { id: "constancia-1", folio: "TSC-20261223-7KQ4MX" },
      now
    });
    const [notice] = await noticesOf(guard.id);
    assert.match(notice!.title, /Control de accesos ya no vale/);
    assert.match(notice!.body!, /TSC-20261223-7KQ4MX.*El nombre está mal escrito\.$/);
    assert.equal(notice!.href, "/constancias/constancia-1");
  });

  test("un cambio de fecha en la capacitación le llega a cada quien", async () => {
    const guard = await app.user();
    await sessionChanged(prisma, { change: "CANCELLED", userIds: [guard.id], title: "Uso de extintor", startsAt: now, place: "Caseta 1", now });
    const [notice] = await noticesOf(guard.id);
    assert.match(notice!.title, /Uso de extintor/);
    assert.equal(notice!.href, "/inicio");
    // Sin lugar, la frase acaba en la hora y no lleva dos puntos.
    await sessionChanged(prisma, { change: "MOVED", userIds: [guard.id], title: "Uso de extintor", startsAt: now, place: null, now });
    const moved = (await noticesOf(guard.id)).find((item) => item.title.startsWith("Cambió"));
    assert.match(moved!.body!, /^Ahora es el .+ [ap]\.m\.$/);
  });
}
