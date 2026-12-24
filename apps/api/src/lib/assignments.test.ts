import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import {
  applyAssignments,
  pauseEnrollments,
  registerTraining,
  renewEnrollment,
  syncCourse,
  syncPeople,
  syncService
} from "./assignments.js";
import { refreshProgress } from "./completion.js";
import { transaction } from "./notify.js";
import { openReinforcement, releaseReinforcement } from "./reinforcement.js";
import { endOfLocalDay } from "./time.js";
import { TRAINING_STATUSES, accreditedWhere, isAccredited, trainingFactsSelect, trainingStatus, trainingStatusWhere } from "./training-status.js";

const app = await startApp();
const DAY = 86_400_000;

if (app) {
  const { prisma } = app;
  const now = new Date();
  const enrollmentOf = (userId: string, courseId: string) =>
    prisma.enrollment.findUniqueOrThrow({ where: { userId_courseId: { userId, courseId } } });

  test("asignar pone el plazo del curso y avisa una sola vez aunque sean varios cursos", async () => {
    const person = await app.user();
    const [one, two] = [await app.course({ defaultDueDays: 15 }), await app.course()];
    const result = await transaction((tx) =>
      applyAssignments(tx, [one, two].map((course) => ({ userId: person.id, courseId: course.id })), {
        assignedById: null,
        now
      })
    );
    assert.equal(result.created, 2);
    assert.equal((await enrollmentOf(person.id, one.id)).expiresAt?.toISOString(), endOfLocalDay(now, 15).toISOString());
    assert.equal((await enrollmentOf(person.id, two.id)).expiresAt, null);

    const notices = await prisma.notification.findMany({ where: { userId: person.id } });
    assert.equal(notices.length, 1);
    assert.match(notices[0]!.title, /2 cursos nuevos/);
    assert.equal(notices[0]!.href, "/cursos");
  });

  test("volver a asignar no degrada a quien ya acreditó ni reinicia a quien va a la mitad", async () => {
    const [done, half] = [await app.user(), await app.user()];
    const course = await app.course();
    await app.enroll(done.id, course.id, { status: "COMPLETED", completedAt: now, accreditedAt: now, progressPercent: 100 });
    await app.enroll(half.id, course.id, { progressPercent: 50, expiresAt: new Date(now.getTime() + DAY) });

    const result = await transaction((tx) =>
      applyAssignments(tx, [done, half].map((person) => ({ userId: person.id, courseId: course.id, dueDays: 30 })), {
        assignedById: null,
        now
      })
    );
    assert.deepEqual([result.created, result.already], [0, 2]);
    assert.equal((await enrollmentOf(done.id, course.id)).status, "COMPLETED");
    assert.equal(Number((await enrollmentOf(half.id, course.id)).progressPercent), 50);
  });

  test("un curso sin publicar no se asigna", async () => {
    const person = await app.user();
    const course = await app.course({ status: "DRAFT", title: "Borrador" });
    const result = await transaction((tx) =>
      applyAssignments(tx, [{ userId: person.id, courseId: course.id }], { assignedById: null, now })
    );
    assert.deepEqual(result.unpublished, ["Borrador"]);
    assert.equal(await prisma.enrollment.count({ where: { userId: person.id } }), 0);
  });

  test("con capacitación en sitio, el plazo corre desde que se registra", async () => {
    const [person, trainer] = [await app.user(), await app.user({ roles: ["TEACHER"] })];
    const course = await app.course({ requiresSession: true, defaultDueDays: 15 });
    await transaction((tx) => applyAssignments(tx, [{ userId: person.id, courseId: course.id }], { assignedById: null, now }));
    assert.equal((await enrollmentOf(person.id, course.id)).expiresAt, null);

    const trainedAt = new Date(now.getTime() - 2 * DAY);
    await transaction((tx) =>
      registerTraining(tx, { userIds: [person.id], courseId: course.id, trainedAt, trainedById: trainer.id, now })
    );
    const enrollment = await enrollmentOf(person.id, course.id);
    assert.equal(enrollment.expiresAt?.toISOString(), endOfLocalDay(trainedAt, 15).toISOString());
    assert.equal(enrollment.trainedById, trainer.id);
  });

  test("una capacitación registrada tarde no deja un plazo vencido, y la firma quien la dio", async () => {
    const [waiting, fresh, lapsed] = [await app.user(), await app.user(), await app.user()];
    const [admin, trainer] = [await app.user({ roles: ["ADMIN"] }), await app.user({ roles: ["TEACHER"] })];
    const course = await app.course({ requiresSession: true, defaultDueDays: 7 });
    const trainedAt = new Date(now.getTime() - 20 * DAY);
    const longAgo = new Date(now.getTime() - 400 * DAY);
    await app.enroll(waiting.id, course.id, { dueDays: 7 });
    // Su acreditación venció: tomó la capacitación otra vez y empieza una vuelta nueva.
    await app.enroll(lapsed.id, course.id, {
      status: "COMPLETED",
      completedAt: longAgo,
      accreditedAt: longAgo,
      accreditedUntil: new Date(now.getTime() - 35 * DAY)
    });

    await transaction((tx) =>
      registerTraining(tx, { userIds: [waiting.id], courseId: course.id, trainedAt, trainedById: trainer.id, now })
    );
    await transaction((tx) =>
      applyAssignments(
        tx,
        [fresh, lapsed].map((person) => ({ userId: person.id, courseId: course.id, trainedById: trainer.id })),
        { assignedById: admin.id, trainedAt, now }
      )
    );
    for (const person of [waiting, fresh, lapsed]) {
      const enrollment = await enrollmentOf(person.id, course.id);
      assert.equal(enrollment.expiresAt?.toISOString(), endOfLocalDay(now, 7).toISOString());
      assert.deepEqual([enrollment.trainedAt?.toISOString(), enrollment.trainedById], [trainedAt.toISOString(), trainer.id]);
    }
    assert.equal((await enrollmentOf(fresh.id, course.id)).assignedById, admin.id);
    assert.equal((await enrollmentOf(lapsed.id, course.id)).cycle, 2);
  });

  test("entrar a un servicio asigna sus cursos según el puesto y salir pone en pausa lo que falta", async () => {
    const person = await app.user();
    const [everyone, leaders, forAll] = [await app.course(), await app.course(), await app.course({ audience: "EVERYONE" })];
    const service = await app.service();
    await prisma.serviceCourse.createMany({
      data: [
        { serviceId: service.id, courseId: everyone.id, dueDays: 10 },
        { serviceId: service.id, courseId: leaders.id, positions: ["Jefe de turno"] }
      ]
    });
    const assignment = await prisma.serviceAssignment.create({
      data: { userId: person.id, serviceId: service.id, position: "Guardia" }
    });

    await transaction((tx) => syncService(tx, { serviceId: service.id, actorId: null, now }));
    const mine = await prisma.enrollment.findMany({ where: { userId: person.id }, orderBy: { enrolledAt: "asc" } });
    assert.deepEqual(new Set(mine.map((item) => item.courseId)), new Set([everyone.id, forAll.id]));
    assert.equal((await enrollmentOf(person.id, everyone.id)).serviceId, service.id);

    await prisma.serviceAssignment.update({ where: { id: assignment.id }, data: { endedAt: now } });
    await transaction((tx) => syncPeople(tx, { userIds: [person.id], actorId: null, now }));
    assert.equal((await enrollmentOf(person.id, everyone.id)).status, "SUSPENDED");
    assert.equal((await enrollmentOf(person.id, forAll.id)).status, "ACTIVE");
  });

  test("retomar no le quita lo terminado a quien ya acreditó, y a quien ya se capacitó le da un plazo desde hoy", async () => {
    const person = await app.user();
    const ago = (days: number) => new Date(now.getTime() - days * DAY);
    const [valid, expired] = [await app.course(), await app.course()];
    const [trained, registering] = [
      await app.course({ requiresSession: true, defaultDueDays: 15 }),
      await app.course({ requiresSession: true, defaultDueDays: 15 })
    ];
    const done = { status: "SUSPENDED", completedAt: ago(400), progressPercent: 100, scorePercent: 90 } as const;
    await app.enroll(person.id, valid.id, done);
    await app.enroll(person.id, expired.id, { ...done, accreditedAt: ago(400), accreditedUntil: ago(30) });
    await app.enroll(person.id, trained.id, { status: "SUSPENDED", trainedAt: ago(90) });
    await app.enroll(person.id, registering.id, { status: "SUSPENDED" });

    const assign = (courseIds: string[], trainedAt: Date | null) =>
      transaction((tx) =>
        applyAssignments(tx, courseIds.map((courseId) => ({ userId: person.id, courseId })), { assignedById: null, trainedAt, now })
      );
    const result = await assign([valid.id, expired.id, trained.id], null);
    assert.deepEqual([result.resumed, result.renewed], [2, 1]);
    const kept = await enrollmentOf(person.id, valid.id);
    assert.deepEqual([kept.status, Number(kept.progressPercent), Number(kept.scorePercent)], ["COMPLETED", 100, 90]);
    assert.equal((await enrollmentOf(person.id, expired.id)).cycle, 2);
    const inFifteenDays = endOfLocalDay(now, 15).toISOString();
    assert.equal((await enrollmentOf(person.id, trained.id)).expiresAt?.toISOString(), inFifteenDays);

    await assign([registering.id], ago(2));
    const registered = await enrollmentOf(person.id, registering.id);
    assert.equal(registered.trainedAt?.toISOString(), ago(2).toISOString());
    assert.equal(registered.expiresAt?.toISOString(), endOfLocalDay(ago(2), 15).toISOString());
  });

  test("volver a un servicio retoma lo que se pausó al salir, y lo que se pausó a mano espera a que alguien lo pida", async () => {
    const person = await app.user();
    const [left, stopped] = [await app.course(), await app.course()];
    const service = await app.service({ courseIds: [left.id, stopped.id] });
    const sync = () => transaction((tx) => syncPeople(tx, { userIds: [person.id], actorId: null, now }));
    const states = async () => {
      const [one, two] = [await enrollmentOf(person.id, left.id), await enrollmentOf(person.id, stopped.id)];
      return [one.status, one.pauseReason, two.status, two.pauseReason];
    };

    const first = await prisma.serviceAssignment.create({ data: { userId: person.id, serviceId: service.id } });
    await sync();
    const { id } = await enrollmentOf(person.id, stopped.id);
    await transaction((tx) => pauseEnrollments(tx, { enrollmentIds: [id], reason: "MANUAL", now }));
    await prisma.serviceAssignment.update({ where: { id: first.id }, data: { endedAt: now } });
    await sync();
    assert.deepEqual(await states(), ["SUSPENDED", "LEFT_SERVICE", "SUSPENDED", "MANUAL"]);

    await prisma.serviceAssignment.create({ data: { userId: person.id, serviceId: service.id } });
    await sync();
    assert.deepEqual(await states(), ["ACTIVE", null, "SUSPENDED", "MANUAL"]);

    await transaction((tx) => applyAssignments(tx, [{ userId: person.id, courseId: stopped.id }], { assignedById: null, now }));
    assert.deepEqual(await states(), ["ACTIVE", null, "ACTIVE", null]);
  });

  test("lo que se pausó a mano sigue en pausa, y lo que se retoma tras dejar un servicio no se vuelve a pausar", async () => {
    const person = await app.user();
    const course = await app.course();
    const service = await app.service({ courseIds: [course.id] });
    const { id } = await prisma.serviceAssignment.create({ data: { userId: person.id, serviceId: service.id } });
    const sync = () => transaction((tx) => syncPeople(tx, { userIds: [person.id], actorId: null, now }));
    const status = async () => (await enrollmentOf(person.id, course.id)).status;

    await sync();
    await prisma.enrollment.updateMany({ where: { userId: person.id }, data: { status: "SUSPENDED", pauseReason: "MANUAL" } });
    await sync();
    assert.equal(await status(), "SUSPENDED");

    // Al irse deja de ser del servicio. Quien se lo asigne después lo hace por su cuenta.
    await prisma.serviceAssignment.update({ where: { id }, data: { endedAt: now } });
    await sync();
    await transaction((tx) => applyAssignments(tx, [{ userId: person.id, courseId: course.id }], { assignedById: null, now }));
    await sync();
    assert.equal(await status(), "ACTIVE");
  });

  test("al publicar un curso para todos lo recibe toda cuenta de colaborador, no las dadas de baja", async () => {
    const [active, gone, teacher] = [
      await app.user(),
      await app.user({ status: "DISABLED" }),
      await app.user({ roles: ["TEACHER"] })
    ];
    const course = await app.course({ audience: "EVERYONE" });
    await transaction((tx) => syncCourse(tx, { courseId: course.id, actorId: null, now }));
    const ids = (await prisma.enrollment.findMany({ where: { courseId: course.id } })).map((item) => item.userId);
    assert.ok(ids.includes(active.id));
    assert.ok(!ids.includes(gone.id));
    assert.ok(!ids.includes(teacher.id));
  });

  test("terminar el curso acredita, emite una sola constancia y avisa a la persona y a quien imparte", async () => {
    const [person, teacher, admin] = [
      await app.user({ name: "Ana Prueba" }),
      await app.user({ roles: ["TEACHER"] }),
      await app.user({ roles: ["ADMIN"] })
    ];
    const course = await app.course({ teacherId: teacher.id, certificateValidityMonths: 12, certificateHours: 4 });
    const quiz = await app.quiz(course.id);
    await app.enroll(person.id, course.id);
    await prisma.lessonProgress.createMany({
      data: course.lessonIds.map((lessonId) => ({ userId: person.id, lessonId, completedAt: now }))
    });

    const before = await transaction((tx) => refreshProgress(tx, { userId: person.id, courseId: course.id, now }));
    assert.equal(before.newlyCompleted, false);
    assert.equal(before.progressPercent, 66.67);

    await prisma.quizAttempt.create({ data: { userId: person.id, quizId: quiz.id, status: "PASSED", scorePercent: 90 } });
    // Dos peticiones a la vez: solo una acredita.
    const both = await Promise.all(
      [1, 2].map(() => transaction((tx) => refreshProgress(tx, { userId: person.id, courseId: course.id, now })))
    );
    assert.equal(both.filter((item) => item.newlyCompleted).length, 1);

    const certificates = await prisma.certificate.findMany({ where: { userId: person.id } });
    assert.equal(certificates.length, 1);
    const [certificate] = certificates;
    assert.match(certificate!.folio, /^TSC-\d{8}-[2-9A-HJKMNP-Z]{6}$/);
    const snapshot = certificate!.snapshot as { personName: string; hours: number; scorePercent: number };
    assert.deepEqual([snapshot.personName, snapshot.hours, snapshot.scorePercent], ["Ana Prueba", 4, 90]);

    const enrollment = await enrollmentOf(person.id, course.id);
    assert.equal(enrollment.accreditedUntil?.toISOString(), certificate!.validUntil?.toISOString());
    for (const userId of [person.id, teacher.id, admin.id]) {
      assert.equal(await prisma.notification.count({ where: { userId, title: { contains: "acredit", mode: "insensitive" } } }), 1);
    }
  });

  test("renovar guarda la vuelta anterior, reinicia el avance y conserva la acreditación", async () => {
    const person = await app.user();
    const course = await app.course();
    const until = new Date(now.getTime() + 10 * DAY);
    const enrollment = await app.enroll(person.id, course.id, {
      status: "COMPLETED",
      progressPercent: 100,
      completedAt: now,
      accreditedAt: now,
      accreditedUntil: until,
      scorePercent: 95
    });
    await prisma.lessonProgress.create({ data: { userId: person.id, lessonId: course.lessonIds[0]!, completedAt: now } });

    await transaction((tx) => renewEnrollment(tx, { enrollmentId: enrollment.id, reason: "Prueba", closedById: null, now }));
    const renewed = await enrollmentOf(person.id, course.id);
    assert.deepEqual([renewed.cycle, renewed.status, Number(renewed.progressPercent)], [2, "ACTIVE", 0]);
    assert.equal(renewed.accreditedUntil?.toISOString(), until.toISOString());
    assert.equal(isAccredited(renewed, now), true);
    assert.equal(isAccredited(renewed, new Date(until.getTime() + 1)), false);
    assert.equal(await prisma.lessonProgress.count({ where: { userId: person.id, completedAt: { not: null } } }), 0);
    const [cycle] = await prisma.enrollmentCycle.findMany({ where: { userId: person.id } });
    assert.deepEqual([cycle!.cycle, Number(cycle!.scorePercent)], [1, 95]);
  });

  test("si varias personas asignan a la vez un curso vencido, empieza una sola vuelta nueva", async () => {
    const person = await app.user();
    const course = await app.course();
    const old = new Date(now.getTime() - 400 * DAY);
    await app.enroll(person.id, course.id, {
      status: "COMPLETED",
      progressPercent: 100,
      completedAt: old,
      accreditedAt: old,
      accreditedUntil: new Date(now.getTime() - DAY)
    });
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        transaction((tx) => applyAssignments(tx, [{ userId: person.id, courseId: course.id }], { assignedById: null, now }))
      )
    );
    assert.equal(results.reduce((total, item) => total + item.renewed, 0), 1);
    assert.equal(results.reduce((total, item) => total + item.already, 0), 5);
    assert.equal((await enrollmentOf(person.id, course.id)).cycle, 2);
    assert.equal(await prisma.notification.count({ where: { userId: person.id } }), 1);
  });

  test("un refuerzo le toca al responsable del servicio y se libera una sola vez", async () => {
    const [person, manager, teacher] = [
      await app.user(),
      await app.user({ roles: ["TEACHER"] }),
      await app.user({ roles: ["TEACHER"] })
    ];
    const course = await app.course({ teacherId: teacher.id });
    const quiz = await app.quiz(course.id);
    const service = await app.service({ managerIds: [manager.id] });
    await prisma.serviceAssignment.create({ data: { userId: person.id, serviceId: service.id } });
    await app.enroll(person.id, course.id);
    const attempt = await prisma.quizAttempt.create({ data: { userId: person.id, quizId: quiz.id, status: "FAILED" } });

    const id = await transaction((tx) =>
      openReinforcement(tx, {
        userId: person.id,
        courseId: course.id,
        quizId: quiz.id,
        attemptId: attempt.id,
        cycle: 1,
        topics: [{ topic: "Extintores", correct: 1, total: 3, percent: 33 }],
        now
      })
    );
    assert.equal((await prisma.reinforcement.findUniqueOrThrow({ where: { id } })).assigneeId, manager.id);
    assert.equal((await enrollmentOf(person.id, course.id)).reinforcementPending, true);

    const release = () =>
      transaction((tx) =>
        releaseReinforcement(tx, { id, method: "EN_SITIO", notes: "Repasamos", resolvedById: manager.id, now })
      );
    const results = await Promise.all([release(), release()]);
    assert.deepEqual(results.sort(), [false, true]);
    assert.equal((await enrollmentOf(person.id, course.id)).reinforcementPending, false);
    assert.equal(await prisma.notification.count({ where: { userId: person.id, kind: "EXAM" } }), 1);
  });

  test("el estado calculado y su filtro en la base dicen lo mismo en todas las combinaciones", async () => {
    const [plain, onSite] = [await app.course(), await app.course({ requiresSession: true })];
    const [past, future] = [new Date(now.getTime() - DAY), new Date(now.getTime() + DAY)];
    for (const status of ["ACTIVE", "COMPLETED", "SUSPENDED", "EXPIRED"] as const) {
      for (const expiresAt of [null, past, future]) {
        for (const extra of [
          {},
          { progressPercent: 40, lastActivityAt: now },
          { reinforcementPending: true },
          { trainedAt: now },
          { accreditedAt: past, accreditedUntil: past },
          { accreditedAt: past, accreditedUntil: future }
        ]) {
          const person = await app.user();
          for (const course of [plain, onSite]) {
            await app.enroll(person.id, course.id, { status, expiresAt, ...extra });
          }
        }
      }
    }
    const where = { courseId: { in: [plain.id, onSite.id] } };
    const all = await prisma.enrollment.findMany({ where, select: { id: true, ...trainingFactsSelect } });
    let counted = 0;
    for (const status of TRAINING_STATUSES) {
      const expected = all.filter((item) => trainingStatus(item, now) === status).map((item) => item.id);
      const found = await prisma.enrollment.findMany({ where: { AND: [where, trainingStatusWhere(status, now)] }, select: { id: true } });
      assert.deepEqual(new Set(found.map((item) => item.id)), new Set(expected), status);
      assert.ok(expected.length > 0, `falta un caso de ${status}`);
      counted += expected.length;
    }
    assert.equal(counted, all.length);

    const accredited = await prisma.enrollment.findMany({ where: { AND: [where, accreditedWhere(now)] }, select: { id: true } });
    assert.deepEqual(
      new Set(accredited.map((item) => item.id)),
      new Set(all.filter((item) => isAccredited(item, now)).map((item) => item.id))
    );
  });
}
