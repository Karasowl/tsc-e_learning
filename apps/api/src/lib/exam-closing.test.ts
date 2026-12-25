import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExamResult } from "../contract.js";
import { startApp, type ApiResponse, type TestUser } from "../test/harness.js";
import { pauseEnrollments } from "./assignments.js";
import { refreshCourse } from "./completion.js";
import { saveAnswers } from "./exam-attempt.js";
import { closeExpiredAttempts } from "./exam-closing.js";
import { holdEnrollment } from "./hold-enrollment.js";
import { examCard } from "./learner-state.js";
import type { Db } from "./notify.js";

const DAY = 86_400_000;

const app = await startApp();
if (app) {
  const attempts = "/quizzes/attempts";
  const open = async (user: TestUser, quizId: string): Promise<string> => {
    const { status, body } = await app.as(user).post(attempts, { quizId });
    assert.equal(status, 201, JSON.stringify(body));
    return body.id;
  };
  /** Recorre el reloj de un intento: su hora límite queda a tantos segundos de ahora. */
  const setDue = (id: string, seconds: number) =>
    app.prisma.quizAttempt.update({ where: { id }, data: { dueAt: new Date(Date.now() + seconds * 1000) } });
  const guardIn = async (courseId: string) => {
    const guard = await app.user();
    await app.enroll(guard.id, courseId);
    return guard;
  };

  test("muchos toques a la vez abren un solo intento y lo califican una sola vez", async () => {
    const boss = await app.user({ roles: ["ADMIN"] });
    const course = await app.course({ lessons: 0 });
    const quiz = await app.quiz(course.id, { questions: 3, lockOnFail: true });
    const guard = await guardIn(course.id);
    const api = app.as(guard);
    const once = async (attemptId: string, handIn: () => Promise<Array<{ status: number; body: ExamResult }>>) => {
      const results = await handIn();
      assert.deepEqual([...new Set(results.map((result) => result.status))], [200]);
      results.forEach((result) => assert.deepEqual(result.body, results[0]!.body));
      const [answers, cases, notices, emails] = await Promise.all([
        app.prisma.quizAnswer.count({ where: { attemptId } }),
        app.prisma.reinforcement.count({ where: { attemptId } }),
        app.prisma.notification.count({ where: { userId: boss.id, kind: "REINFORCEMENT" } }),
        app.prisma.notificationLog.count({ where: { userId: guard.id, eventType: "QUIZ_FAILED" } })
      ]);
      assert.deepEqual([answers, cases], [3, 1]);
      return { result: results[0]!.body, notices, emails };
    };

    const opened = await Promise.all(Array.from({ length: 6 }, () => api.post(attempts, { quizId: quiz.id })));
    assert.deepEqual([...new Set(opened.map((response) => response.status))], [201]);
    assert.equal(new Set(opened.map((response) => response.body.id)).size, 1);
    const first: string = opened[0]!.body.id;
    const wrong = { answers: [quiz.wrong(quiz.questionIds[0]!)] };
    const inTime = await once(first, () => Promise.all(Array.from({ length: 4 }, () => api.post(`${attempts}/${first}/submit`, wrong))));
    assert.deepEqual([inTime.notices, inTime.emails, inTime.result.timedOut], [1, 1, false]);

    // Se le acaba el tiempo justo al entregar: llegan juntas la entrega, su pantalla y la vuelta automática.
    await app.prisma.reinforcement.updateMany({ data: { status: "RELEASED" } });
    const second = await open(guard, quiz.id);
    await setDue(second, -11);
    const now = new Date();
    const late = await once(second, async () => {
      const [one, two] = await Promise.all([
        api.post(`${attempts}/${second}/submit`, wrong),
        api.post(`${attempts}/${second}/submit`, wrong),
        closeExpiredAttempts(now),
        closeExpiredAttempts(now),
        closeExpiredAttempts(now, guard.id)
      ]);
      return [one, two];
    });
    assert.deepEqual([late.notices, late.emails, late.result.timedOut, late.result.answered], [2, 2, true, 0]);
  });

  test("si se acaba el tiempo se califica lo guardado, con unos segundos de gracia", async () => {
    const course = await app.course({ lessons: 0 });
    const quiz = await app.quiz(course.id, { questions: 2, maxAttempts: 5 });
    const [first, second] = quiz.questionIds as [string, string];
    const guard = await guardIn(course.id);
    const api = app.as(guard);
    const right = [quiz.right(first), quiz.right(second)];

    // Con el reloj en cero, lo último que contestó todavía entra.
    const one = await open(guard, quiz.id);
    await setDue(one, -5);
    assert.equal((await api.put(`${attempts}/${one}/answers`, { answers: right })).status, 200);
    // Una respuesta que se atoró en el camino no pisa a la que ya se guardó.
    const before = await app.prisma.quizAttempt.findUniqueOrThrow({ where: { id: one } });
    const stuck = await saveAnswers(one, { answers: [quiz.wrong(first)], leftCount: 0 }, new Date(before.draftSavedAt!.getTime() - 1000));
    assert.equal(stuck.savedAt, before.draftSavedAt!.toISOString());

    // Pasada la gracia ya no, y el teléfono se quedó sin batería: se califica solo.
    const { dueAt } = await setDue(one, -11);
    const refused = await api.put(`${attempts}/${one}/answers`, { answers: [quiz.wrong(first)] });
    assert.deepEqual([refused.status, refused.body.code], [409, "FINISHED"]);
    const result: ExamResult = (await api.get(`${attempts}/${one}/result`)).body;
    assert.deepEqual([result.passed, result.timedOut, result.correct, result.submittedAt], [true, true, 2, dueAt!.toISOString()]);
    const [notice] = await app.prisma.notification.findMany({ where: { userId: guard.id, kind: "EXAM" } });
    assert.deepEqual([notice?.title, notice?.href], [`Aprobaste el examen de ${course.title}`, `/resultado/${one}`]);

    // Quien entrega ya vencido se queda con lo que tenía guardado, no con lo que contestó después.
    const slow = await guardIn(course.id);
    const two = await open(slow, quiz.id);
    await app.as(slow).put(`${attempts}/${two}/answers`, { answers: [quiz.right(first)] });
    await setDue(two, -60);
    const late = (await app.as(slow).post(`${attempts}/${two}/submit`, { answers: right })).body;
    assert.deepEqual([late.scorePercent, late.answered, late.timedOut, late.attemptsLeft], [50, 1, true, 4]);

    // Y al abrir su pantalla ya sale cerrado, aunque la vuelta automática no haya pasado.
    const away = await guardIn(course.id);
    await setDue(await open(away, quiz.id), -60);
    const intro = await app.as(away).get(`/quizzes/${quiz.id}/intro`);
    assert.deepEqual([intro.body.state, intro.body.attemptsUsed, intro.body.openAttemptId], ["READY", 1, null]);
  });

  test("lo olvidado y lo dañado se anula sin contar, y no detiene a los demás", async () => {
    const teacher = await app.user({ roles: ["TEACHER"] });
    const course = await app.course({ lessons: 0, teacherId: teacher.id });
    const timed = await app.quiz(course.id, { questions: 2, maxAttempts: 1 });
    const free = await app.quiz(course.id, { questions: 2, maxAttempts: 1, timeLimitSec: null });
    const [broken, normal, idle, busy] = [await guardIn(course.id), await guardIn(course.id), await guardIn(course.id), await guardIn(course.id)];

    const damaged = await open(broken, timed.id);
    await app.prisma.quizAttempt.update({ where: { id: damaged }, data: { rulesSnapshot: { questions: "?" } } });
    await setDue(damaged, -30);
    const expired = await open(normal, timed.id);
    await setDue(expired, -20);
    const weekAgo = new Date(Date.now() - 8 * DAY);
    const forgotten = await open(idle, free.id);
    await app.prisma.quizAttempt.update({ where: { id: forgotten }, data: { startedAt: weekAgo, draftSavedAt: weekAgo } });
    const active = await open(busy, free.id);
    await app.prisma.quizAttempt.update({ where: { id: active }, data: { startedAt: weekAgo, draftSavedAt: new Date() } });
    const preview = await app.as(teacher).post(attempts, { quizId: timed.id, preview: true });
    await setDue(preview.body.id, -30);

    assert.equal(await closeExpiredAttempts(new Date()), 4);
    assert.equal(await closeExpiredAttempts(new Date()), 0);
    const statuses = await app.prisma.quizAttempt.findMany({
      where: { quizId: { in: [timed.id, free.id] } },
      select: { id: true, status: true }
    });
    assert.deepEqual(
      new Map(statuses.map((item) => [item.id, item.status])),
      new Map([[damaged, "VOIDED"], [expired, "FAILED"], [forgotten, "VOIDED"], [active, "IN_PROGRESS"]])
    );

    // No le cuesta su único intento, y si dejó la pantalla abierta le dice qué hacer.
    assert.equal((await examCard(app.prisma, { userId: idle.id, quizId: free.id }))?.state, "READY");
    for (const response of [await app.as(broken).get(`${attempts}/${damaged}`), await app.as(broken).post(`${attempts}/${damaged}/submit`)]) {
      assert.deepEqual([response.status, response.body.code], [410, "VOIDED"]);
    }
    assert.notEqual(await open(broken, timed.id), damaged);
  });

  test("dos exámenes aprobados a la vez acreditan el curso una sola vez", async () => {
    const course = await app.course({ lessons: 0 });
    const [first, second] = [await app.quiz(course.id, { questions: 1 }), await app.quiz(course.id, { questions: 1 })];
    const finish = async () => {
      const guard = await guardIn(course.id);
      const [one, two] = [await open(guard, first.id), await open(guard, second.id)];
      const results = await Promise.all([
        app.as(guard).post(`${attempts}/${one}/submit`, { answers: [first.right(first.questionIds[0]!)] }),
        app.as(guard).post(`${attempts}/${two}/submit`, { answers: [second.right(second.questionIds[0]!)] })
      ]);
      assert.deepEqual(results.map((result) => [result.status, result.body.passed]), [[200, true], [200, true]]);
      const enrollment = await app.prisma.enrollment.findFirstOrThrow({ where: { userId: guard.id } });
      assert.equal(enrollment.status, "COMPLETED");
      assert.equal(await app.prisma.certificate.count({ where: { userId: guard.id } }), 1);
    };
    await Promise.all(Array.from({ length: 5 }, finish));
  });

  test("mientras alguien pausa, renueva o quita el examen, cada petición espera su turno", async () => {
    /** Hace un cambio en dos pasos. Entre uno y otro llegan las peticiones de los demás. */
    const meanwhile = async (
      first: (tx: Db) => Promise<unknown>,
      requests: () => Array<Promise<ApiResponse>>,
      second?: (tx: Db) => Promise<unknown>
    ) => {
      const { waiting } = await app.prisma.$transaction(async (tx) => {
        await first(tx);
        const waiting = Promise.all(requests());
        await new Promise((resolve) => setTimeout(resolve, 150));
        await second?.(tx);
        return { waiting };
      });
      return waiting;
    };
    const boss = await app.user({ roles: ["ADMIN"] });
    const course = await app.course({ lessons: 0 });
    const quiz = await app.quiz(course.id, { questions: 1, lockOnFail: true });
    const other = await app.quiz(course.id, { questions: 1 });
    const [paused, renewed, late, ready] = [await guardIn(course.id), await guardIn(course.id), await guardIn(course.id), await guardIn(course.id)];
    const now = new Date();

    // Pausar cancela el refuerzo que otra persona estaba liberando.
    await app.as(paused).post(`${attempts}/${await open(paused, quiz.id)}/submit`);
    const item = await app.prisma.reinforcement.findFirstOrThrow({ where: { userId: paused.id } });
    const enrollment = await app.prisma.enrollment.findFirstOrThrow({ where: { userId: paused.id } });
    const [release] = await meanwhile(
      (tx) => holdEnrollment(tx, paused.id, course.id),
      () => [app.as(boss).post(`/reinforcements/${item.id}/release`, { method: "LLAMADA" })],
      (tx) => pauseEnrollments(tx, { enrollmentIds: [enrollment.id], reason: "MANUAL", now })
    );
    assert.deepEqual([release!.status, release!.body.code], [409, "ALREADY_RESOLVED"]);

    // Quien abre su examen justo cuando le renuevan el curso empieza en la vuelta nueva.
    const [begun] = await meanwhile(
      (tx) => tx.enrollment.updateMany({ where: { userId: renewed.id }, data: { cycle: 2 } }),
      () => [app.as(renewed).post(attempts, { quizId: quiz.id })]
    );
    assert.equal((await app.prisma.quizAttempt.findUniqueOrThrow({ where: { id: begun!.body.id } })).cycle, 2);

    // Quitar un examen lo aparta y después pone al día a la gente. Lo que ya entregó cuenta.
    const attempt = await open(late, quiz.id);
    await app.prisma.enrollment.updateMany({ where: { courseId: course.id }, data: { progressPercent: 50 } });
    const [sent, refused, another] = await meanwhile(
      (tx) => tx.$executeRaw`SELECT 1 FROM "Quiz" WHERE id = ${quiz.id} FOR UPDATE`,
      () => [
        app.as(late).post(`${attempts}/${attempt}/submit`),
        app.as(ready).post(attempts, { quizId: quiz.id }),
        app.as(ready).post(attempts, { quizId: other.id })
      ],
      async (tx) => {
        await tx.quiz.update({ where: { id: quiz.id }, data: { status: "ARCHIVED" } });
        await refreshCourse(tx, { courseId: course.id, now });
      }
    );
    assert.deepEqual([sent!.status, sent!.body.passed, refused!.status, another!.status], [200, false, 404, 201]);
  });

  test("un grupo entero entrega en el mismo instante", async () => {
    await app.user({ roles: ["ADMIN"] });
    const course = await app.course({ lessons: 0 });
    const quiz = await app.quiz(course.id, { questions: 5, lockOnFail: true, topics: ["Radio"] });
    const group = await Promise.all(Array.from({ length: 40 }, () => guardIn(course.id)));
    const ids = await Promise.all(group.map((guard) => open(guard, quiz.id)));
    const results = await Promise.all(group.map((guard, index) => app.as(guard).post(`${attempts}/${ids[index]}/submit`)));
    assert.deepEqual([...new Set(results.map((result) => `${result.status} ${result.body.state}`))], ["200 REINFORCEMENT"]);
    assert.equal(await app.prisma.reinforcement.count({ where: { quizId: quiz.id } }), 40);
  });
}
