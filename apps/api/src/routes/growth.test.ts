import assert from "node:assert/strict";
import { test } from "node:test";
import type { CourseCard, Growth, MyCertificates, SessionRow } from "../contract.js";
import { syncPeople } from "../lib/assignments.js";
import { BADGES } from "../lib/gamification.js";
import { transaction } from "../lib/notify.js";
import { endOfLocalDay, formatLongDate } from "../lib/time.js";
import { startApp } from "../test/harness.js";

const day = (days: number) => new Date(Date.now() + days * 86_400_000);

const app = await startApp();
if (app) {
  const { prisma } = app;
  await prisma.achievement.createMany({ data: BADGES.map((badge) => ({ ...badge })) });
  const [guardJob, chiefJob, supervisorJob] = await Promise.all(
    ["Guardia", "Jefe de turno", "Supervisor"].map((name, level) => prisma.jobProfile.create({ data: { name, level: level + 1 } }))
  );
  const asks = (profileId: string, courseId: string) => prisma.jobProfileCourse.create({ data: { profileId, courseId } });

  test("su historia sale de lo último a lo primero, sin pruebas ni intentos anulados", async () => {
    const guard = await app.user({ jobProfileId: guardJob!.id });
    const course = await app.course({ title: "Control de accesos", lessons: 3 });
    const removed = await app.course({ title: "Curso retirado", lessons: 1 });
    const quiz = await app.quiz(course.id, { title: "Examen final" });
    await asks(guardJob!.id, course.id);
    await app.enroll(guard.id, course.id);
    const service = await app.service({ name: "Torre Norte", clientName: "Cliente Ejemplo" });
    await prisma.serviceAssignment.create({
      data: { userId: guard.id, serviceId: service.id, position: "Guardia", startedAt: day(-30), endedAt: day(-20) }
    });
    const [attended, missed] = await Promise.all(
      ["Uso de extintor", "Primeros auxilios"].map((title) =>
        prisma.trainingSession.create({ data: { title, startsAt: day(-7), status: "DONE", place: "Caseta 1" } })
      )
    );
    await prisma.trainingAttendance.createMany({
      data: [
        { sessionId: attended!.id, userId: guard.id, attended: true },
        { sessionId: missed!.id, userId: guard.id, attended: false }
      ]
    });
    const [first, second, third] = course.lessonIds;
    await prisma.lessonProgress.createMany({
      data: [
        { userId: guard.id, lessonId: removed.lessonIds[0]!, completedAt: day(-6) },
        { userId: guard.id, lessonId: first!, completedAt: day(-5) },
        { userId: guard.id, lessonId: second!, completedAt: day(-5) },
        { userId: guard.id, lessonId: third!, completedAt: day(-4) }
      ]
    });
    const attempt = { quizId: quiz.id, userId: guard.id, passingPercent: 80 };
    const topics = (correct: number) => [{ topic: "Accesos", correct, total: 4, percent: 0 }];
    // Aprobó, y en ese mismo instante salieron su constancia y su insignia.
    const passedAt = day(-2);
    const [failed, passed] = await Promise.all([
      prisma.quizAttempt.create({
        data: { ...attempt, status: "FAILED", scorePercent: 60, startedAt: day(-3), submittedAt: day(-3), topicScores: topics(1) }
      }),
      prisma.quizAttempt.create({
        data: {
          ...attempt,
          status: "PASSED",
          scorePercent: 92.5,
          startedAt: day(-2.1),
          submittedAt: passedAt,
          topicScores: topics(3)
        }
      }),
      prisma.quizAttempt.create({ data: { ...attempt, status: "PASSED", scorePercent: 100, startedAt: day(-1), preview: true } }),
      prisma.quizAttempt.create({ data: { ...attempt, status: "VOIDED", scorePercent: 10, startedAt: day(-1) } }),
      prisma.quizAttempt.create({ data: { ...attempt, status: "IN_PROGRESS", startedAt: day(-0.1) } })
    ]);
    const certificate = await prisma.certificate.create({
      data: {
        userId: guard.id,
        courseId: course.id,
        folio: "TSC-1",
        verificationCode: "a",
        pdfStorageKey: "",
        issuedAt: passedAt,
        validUntil: day(363)
      }
    });
    const badge = await prisma.achievement.findUniqueOrThrow({ where: { slug: "primer-diploma" } });
    await prisma.achievementAward.create({ data: { userId: guard.id, achievementId: badge.id, awardedAt: passedAt } });

    const { status, body } = await app.as(guard).get("/me/growth");
    assert.equal(status, 200);
    const growth: Growth = body;
    assert.deepEqual(
      growth.timeline.map(({ date: _date, ...moment }) => moment),
      [
        { kind: "BADGE", title: 'Ganaste la insignia "Primera constancia"', detail: "Acreditaste tu primer curso.", href: null },
        {
          kind: "CERTIFICATE",
          title: 'Obtuviste tu constancia de "Control de accesos"',
          detail: `Con vigencia hasta el ${formatLongDate(day(363))}.`,
          href: `/constancias/${certificate.id}`
        },
        {
          kind: "EXAM_PASSED",
          title: 'Aprobaste "Examen final"',
          detail: "Control de accesos. Sacaste 92.5%.",
          href: `/resultado/${passed!.id}`
        },
        {
          kind: "EXAM_FAILED",
          title: 'Presentaste "Examen final"',
          detail: "Control de accesos. Sacaste 60%. El mínimo era 80%.",
          href: `/resultado/${failed!.id}`
        },
        { kind: "LESSON", title: 'Terminaste la clase "Clase 3"', detail: "Control de accesos", href: `/cursos/${course.id}` },
        { kind: "LESSON", title: "Terminaste 2 clases", detail: "Control de accesos", href: `/cursos/${course.id}` },
        // Ya no lo tiene asignado: se recuerda, pero no lleva a una pantalla que no abre.
        { kind: "LESSON", title: 'Terminaste la clase "Clase 1"', detail: "Curso retirado", href: null },
        { kind: "SESSION", title: 'Asististe a "Uso de extintor"', detail: "Caseta 1", href: null },
        { kind: "SERVICE", title: "Entraste al servicio Torre Norte", detail: "Cliente Ejemplo, Guardia", href: null }
      ]
    );
    assert.deepEqual(growth.scores.map((item) => [item.scorePercent, item.passed]), [[60, false], [92.5, true]]);
    assert.deepEqual(growth.topics, [{ topic: "Accesos", correct: 3, total: 4, percent: 75 }]);
    assert.deepEqual(growth.badges.map((item) => item.slug), BADGES.map((item) => item.slug));
    assert.deepEqual(
      growth.badges.flatMap((item) => (item.earnedAt ? [[item.title, item.earnedAt]] : [])),
      [["Primera constancia", passedAt.toISOString()]]
    );
    assert.deepEqual([growth.rank.name, growth.ranks.map((rank) => rank.reached)], ["Aspirante", [true, ...Array(5).fill(false)]]);
    assert.deepEqual([growth.stats.examsPassed, growth.path.map((step) => step.state)], [1, ["CURRENT", "NEXT", "LATER"]]);
  });

  test("las insignias que ganó el mismo día salen juntas", async () => {
    const guard = await app.user();
    const won = await prisma.achievement.findMany({
      where: { slug: { in: ["examinador-aprobado", "a-la-primera"] } },
      orderBy: { title: "asc" }
    });
    const at = endOfLocalDay(day(-2), 0).getTime();
    await prisma.achievementAward.createMany({
      data: won.map(({ id }, index) => ({ userId: guard.id, achievementId: id, awardedAt: new Date(at - index * 1000) }))
    });
    const { timeline }: Growth = (await app.as(guard).get("/me/growth")).body;
    assert.deepEqual(timeline.map((moment) => [moment.title, moment.detail]), [["Ganaste 2 insignias", "A la primera y Primer examen."]]);
  });

  test("sus calificaciones se comparan con el mínimo que más se repite en sus exámenes", async () => {
    const guard = await app.user();
    const course = await app.course({ title: "Manejo de llaves" });
    const passing = async () => ((await app.as(guard).get("/me/growth")).body as Growth).passingPercent;
    assert.equal(await passing(), 80);
    for (const [index, passingPercent] of [90, 70, 70].entries()) {
      const quiz = await app.quiz(course.id, { title: `Examen ${index}` });
      const at = day(index - 5);
      await prisma.quizAttempt.create({
        data: { quizId: quiz.id, userId: guard.id, passingPercent, status: "PASSED", scorePercent: 95, startedAt: at, submittedAt: at }
      });
    }
    assert.equal(await passing(), 70);
  });

  test("puede empezar por su cuenta lo de su puesto y el siguiente, y nada más", async () => {
    const guard = await app.user({ jobProfileId: guardJob!.id });
    const [mine, next, far, loose, draft] = await Promise.all([
      app.course({ title: "Bitácora", defaultDueDays: 15 }),
      app.course({ title: "Manejo de personal", defaultDueDays: 15 }),
      app.course({ title: "Auditoría" }),
      app.course({ title: "Sin puesto" }),
      app.course({ title: "Borrador", status: "DRAFT" })
    ]);
    await asks(guardJob!.id, mine.id);
    await asks(chiefJob!.id, next.id);
    await asks(chiefJob!.id, draft.id);
    await asks(supervisorJob!.id, far.id);
    const start = (courseId?: string) => app.as(guard).post("/me/growth/start", { courseId });
    for (const course of [far, loose, draft]) {
      const refused = await start(course.id);
      assert.deepEqual([refused.status, refused.body.error.startsWith("Aquí puedes empezar los cursos de tu puesto")], [403, true]);
    }
    assert.equal((await start()).status, 400);

    const twice = await Promise.all([start(next.id), start(next.id)]);
    assert.deepEqual(twice.map((item) => item.status), [200, 200]);
    const card: CourseCard = (await start(next.id)).body;
    assert.deepEqual([card.title, card.status], ["Manejo de personal", "NOT_STARTED"]);
    assert.deepEqual([card.next.label, card.dueAt], ["Empezar el curso", null]);
    // Lo que su puesto ya le pide sí lleva el plazo del curso.
    assert.equal((await start(mine.id)).body.dueAt, endOfLocalDay(new Date(), 15).toISOString());
    assert.equal(await prisma.enrollment.count({ where: { userId: guard.id } }), 2);
    // Solo lo de su puesto entra en su cumplimiento. Al subir de puesto, lo que adelantó se le pide.
    assert.equal((await app.as(guard).get("/me/home")).body.summary.assigned, 1);
    const ahead = { userId_courseId: { userId: guard.id, courseId: next.id } };
    assert.equal((await prisma.enrollment.findUniqueOrThrow({ where: ahead })).assignedById, guard.id);
    const promoted = await app.user({ jobProfileId: chiefJob!.id });
    await prisma.enrollment.create({ data: { userId: promoted.id, courseId: next.id, assignedById: promoted.id } });
    await transaction((tx) => syncPeople(tx, { userIds: [promoted.id], actorId: null, now: new Date() }));
    const asked = await prisma.enrollment.findUniqueOrThrow({ where: { userId_courseId: { userId: promoted.id, courseId: next.id } } });
    assert.deepEqual([asked.assignedById, asked.dueDays], [null, 15]);
    assert.equal(await prisma.notification.count({ where: { userId: guard.id } }), 0);
    const { path }: Growth = (await app.as(guard).get("/me/growth")).body;
    assert.deepEqual(path[1]!.courses.map((course) => [course.title, course.assigned]), [["Manejo de personal", true]]);

    // Una pausa la pone TSC: tocar el botón no la quita.
    const started = { userId: guard.id, courseId: next.id };
    await prisma.enrollment.updateMany({ where: started, data: { status: "SUSPENDED" } });
    const paused = await start(next.id);
    assert.deepEqual([paused.status, paused.body.code], [409, "PAUSED"]);
    assert.equal((await prisma.enrollment.findFirstOrThrow({ where: started })).status, "SUSPENDED");
  });

  test("ve sus constancias, las de aquí y las de fuera, y solo las suyas", async () => {
    const [guard, other] = [await app.user(), await app.user()];
    const course = await app.course({ title: "Uso de radio" });
    const issue = (userId: string, folio: string, cycle: number, validUntil: Date) =>
      prisma.certificate.create({
        data: {
          userId,
          courseId: course.id,
          folio,
          verificationCode: folio,
          pdfStorageKey: "",
          cycle,
          issuedAt: day(cycle - 10),
          validUntil
        }
      });
    await issue(guard.id, "TSC-10", 1, day(5));
    await issue(guard.id, "TSC-11", 2, day(300));
    await issue(other.id, "TSC-12", 1, day(300));
    const file = await prisma.asset.create({
      data: { title: "Diploma.pdf", storageKey: "x", private: true, mimeType: "application/pdf" }
    });
    await prisma.externalCertificate.createMany({
      data: [
        { userId: guard.id, title: "Primeros auxilios", issuer: "Escuela Ejemplo", issuedAt: day(-50), assetId: file.id },
        { userId: other.id, title: "Ajena", issuer: "Escuela Ejemplo" }
      ]
    });
    const { items, external }: MyCertificates = (await app.as(guard).get("/me/certificates")).body;
    assert.deepEqual(items.map((item) => [item.folio, item.current]), [["TSC-11", true], ["TSC-10", false]]);
    assert.deepEqual(external.map((item) => item.title), ["Primeros auxilios"]);
    assert.match(external[0]!.file!.url, /\?e=\d+&s=/);
  });

  test("ve las capacitaciones a las que está convocado hasta que terminan", async () => {
    const guard = await app.user();
    const add = (title: string, startsAt: Date, data: { durationMin?: number; status?: "CANCELLED" } = {}, invited = true) =>
      prisma.trainingSession.create({
        data: { title, startsAt, ...data, ...(invited ? { attendances: { create: { userId: guard.id } } } : {}) }
      });
    const minutes = (value: number) => new Date(Date.now() + value * 60_000);
    await add("Mañana", day(1));
    await add("Ya empezó", minutes(-30), { durationMin: 120 });
    await add("Ya terminó", minutes(-180), { durationMin: 60 });
    await add("Se canceló", day(2), { status: "CANCELLED" });
    await add("No lo convocaron", day(1), {}, false);
    const sessions: SessionRow[] = (await app.as(guard).get("/me/sessions")).body;
    assert.deepEqual(sessions.map((session) => session.title), ["Ya empezó", "Mañana"]);
    assert.deepEqual((await app.as(guard).get("/me/home")).body.sessions, sessions);
  });
}
