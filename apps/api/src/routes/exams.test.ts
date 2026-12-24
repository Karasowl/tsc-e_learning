import assert from "node:assert/strict";
import { test } from "node:test";
import type { QuestionType } from "@prisma/client";
import type { ExamAnswer, ExamAttempt, ExamQuestion, ExamResult } from "../contract.js";
import { BADGES } from "../lib/gamification.js";
import { startApp, type TestUser } from "../test/harness.js";

const app = await startApp();
if (app) {
  const attempts = "/quizzes/attempts";
  const open = async (user: TestUser, quizId: string, preview = false): Promise<ExamAttempt> => {
    const { status, body } = await app.as(user).post(attempts, { quizId, preview });
    assert.equal(status, 201, JSON.stringify(body));
    return body;
  };
  const submit = async (user: TestUser, id: string, answers: ExamAnswer[] = []): Promise<ExamResult> => {
    const { status, body } = await app.as(user).post(`${attempts}/${id}/submit`, { answers });
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  };
  /** Contesta como lo haría el teléfono: con los identificadores que recibió. */
  const pick = (question: ExamQuestion | undefined, label: string): ExamAnswer => ({
    questionId: question!.id,
    selectedOptionIds: [question!.options.find((option) => option.label === label)!.id]
  });

  test("de la pantalla previa a la constancia, con una recarga a la mitad y la entrega repetida", async () => {
    await app.prisma.achievement.createMany({ data: BADGES.map((badge) => ({ ...badge })) });
    const guard = await app.user({ employeeCode: "G-014" });
    const course = await app.course({ lessons: 1 });
    const quiz = await app.quiz(course.id, { questions: 4, topics: ["Radio", "Accesos"], instructions: "Busca un lugar tranquilo." });
    await app.enroll(guard.id, course.id);
    const api = app.as(guard);

    const locked = await api.get(`/quizzes/${quiz.id}/intro`);
    assert.deepEqual(
      [locked.body.state, locked.body.questions, locked.body.minutes, locked.body.topics, locked.body.preview],
      ["LOCKED_LESSONS", 4, 10, ["Radio", "Accesos"], false]
    );
    assert.equal(locked.body.instructions, "Busca un lugar tranquilo.");
    assert.equal(locked.body.person.employeeCode, "G-014");
    const early = await api.post(attempts, { quizId: quiz.id });
    assert.deepEqual([early.status, early.body.code, early.body.error], [409, "LOCKED_LESSONS", locked.body.stateText]);

    await app.prisma.lessonProgress.create({ data: { userId: guard.id, lessonId: course.lessonIds[0]!, completedAt: new Date() } });
    const attempt = await open(guard, quiz.id);
    assert.equal(Date.parse(attempt.dueAt!) - Date.parse(attempt.startedAt), 600_000);
    assert.ok(Math.abs(Date.parse(attempt.serverNow) - Date.now()) < 5_000);
    assert.deepEqual([attempt.passingPercent, attempt.hideTimer, attempt.answers, attempt.preview], [80, false, [], false]);

    const [a, b, c, d] = attempt.questions;
    const draft = [pick(a, "Correcta"), pick(b, "Falsa uno")];
    const saved = await api.put(`${attempts}/${attempt.id}/answers`, { answers: draft, leftCount: 2 });
    assert.deepEqual([saved.status, saved.body.dueAt], [200, attempt.dueAt]);

    // Se le cerró el navegador: al volver sigue donde se quedó.
    assert.equal((await api.get(`/quizzes/${quiz.id}/intro`)).body.openAttemptId, attempt.id);
    const again = await open(guard, quiz.id);
    assert.equal(again.id, attempt.id);
    assert.deepEqual(again.questions, attempt.questions);
    assert.deepEqual(again.answers, draft);
    assert.equal((await api.get(`${attempts}/${attempt.id}/result`)).body.code, "IN_PROGRESS");

    // Lo que manda al entregar vale más que lo guardado, y lo guardado no se pierde.
    const result = await submit(guard, attempt.id, [pick(b, "Correcta"), pick(c, "Correcta"), pick(d, "Correcta")]);
    assert.deepEqual(
      [result.passed, result.scorePercent, result.correct, result.total, result.answered, result.timedOut],
      [true, 100, 4, 4, 4, false]
    );
    assert.deepEqual([result.state, result.stateText, result.questions, result.courseCompleted], ["PASSED", "Aprobado con 100%.", null, true]);
    assert.deepEqual(result.topics.map((topic) => [topic.topic, topic.percent]), [["Accesos", 100], ["Radio", 100]]);
    assert.ok(result.certificate?.folio);
    assert.equal(result.xpDelta, 240);

    // Sin señal, el teléfono vuelve a mandar lo mismo: contesta igual y no suma nada.
    assert.deepEqual(await submit(guard, attempt.id, [pick(a, "Falsa uno")]), result);
    assert.deepEqual((await api.get(`${attempts}/${attempt.id}/result`)).body, result);
    assert.equal((await api.get(`${attempts}/${attempt.id}`)).body.code, "FINISHED");
    assert.equal((await api.put(`${attempts}/${attempt.id}/answers`, { answers: [] })).body.code, "FINISHED");
    const [certificates, points, badges, stored, enrollment, person] = await Promise.all([
      app.prisma.certificate.count({ where: { userId: guard.id } }),
      app.prisma.achievementEvent.count({ where: { userId: guard.id } }),
      app.prisma.achievementAward.findMany({ where: { userId: guard.id }, select: { achievement: { select: { slug: true } } } }),
      app.prisma.quizAttempt.findUniqueOrThrow({ where: { id: attempt.id }, include: { answers: true } }),
      app.prisma.enrollment.findFirstOrThrow({ where: { userId: guard.id } }),
      app.prisma.user.findUniqueOrThrow({ where: { id: guard.id } })
    ]);
    assert.deepEqual([certificates, points, stored.leftCount, stored.answers.length], [1, 1, 2, 4]);
    assert.deepEqual(
      badges.map((badge) => badge.achievement.slug).sort(),
      ["a-la-primera", "examen-perfecto", "examinador-aprobado", "primer-diploma"]
    );
    assert.deepEqual([Number(enrollment.lastScorePercent), enrollment.status, person.currentStreak], [100, "COMPLETED", 1]);

    // Quien vuelve otro día a su resultado no acaba de ganar puntos.
    const hourAgo = new Date(Date.now() - 3_600_000);
    await app.prisma.quizAnswer.updateMany({ where: { attemptId: attempt.id }, data: { gradedAt: hourAgo } });
    await app.prisma.achievementEvent.updateMany({ where: { userId: guard.id }, data: { occurredAt: hourAgo } });
    assert.equal((await api.get(`${attempts}/${attempt.id}/result`)).body.xpDelta, 0);
  });

  test("lo que llega al teléfono no dice la respuesta en ninguna clase de pregunta", async () => {
    const course = await app.course({ lessons: 0 });
    const quiz = await app.quiz(course.id, { questions: 0, timeLimitSec: null, feedbackMode: "FULL" });
    const add = (position: number, type: QuestionType, prompt: string, options: Array<{ label: string; ok?: boolean; pair?: string }>) =>
      app.prisma.question.create({
        data: {
          quizId: quiz.id,
          type,
          prompt,
          position,
          explanation: "Explicación reservada",
          options: {
            create: options.map(({ label, ok = false, pair }, index) => ({
              label,
              value: `reservado ${position}.${index}`,
              isCorrect: ok,
              gapMatch: pair ?? null,
              position: index + 1
            }))
          }
        }
      });
    await add(1, "SINGLE_CHOICE", "¿Quién autoriza?", [{ label: "Turno" }, { label: "Cliente", ok: true }]);
    await add(2, "MULTIPLE_CHOICE", "¿Qué revisas?", [{ label: "Gafete", ok: true }, { label: "Clima" }, { label: "Placas", ok: true }]);
    await add(3, "TRUE_FALSE", "La bitácora se firma.", [{ label: "Verdadero", ok: true }, { label: "Falso" }]);
    const order = await add(4, "ORDERING", "Ordena los pasos", [{ label: "Avisar" }, { label: "Acordonar" }, { label: "Reportar" }]);
    await add(5, "MATCHING", "Relaciona", [
      { label: "Clave 10", pair: "Enterado" },
      { label: "Clave 20", pair: "Repita" },
      { label: "Clave 30", pair: "Emergencia" }
    ]);
    await add(6, "SHORT_TEXT", "¿Con qué te comunicas?", [{ label: "El radio portátil", ok: true }]);
    await add(7, "FILL_IN_THE_BLANK", "Primero el ___ y después el ___.", [{ label: "acordonamiento" }, { label: "informe" }]);
    const realIds = (await app.prisma.questionOption.findMany({ where: { question: { quizId: quiz.id } } })).map((option) => option.id);
    const names = ["isCorrect", "gapMatch", "explanation", "correct", "position"];
    const secrets = [...names, "reservad", "El radio portátil", "acordonamiento", "informe", ...realIds];

    let last: { guard: TestUser; attempt: ExamAttempt } | null = null;
    let sortedRight = 0;
    for (let round = 0; round < 12; round += 1) {
      const guard = await app.user();
      await app.enroll(guard.id, course.id);
      const attempt = await open(guard, quiz.id);
      last = { guard, attempt };
      const reloaded = await app.as(guard).get(`${attempts}/${attempt.id}`);
      const everything = JSON.stringify([attempt, reloaded.body, (await app.as(guard).get(`/quizzes/${quiz.id}/intro`)).body]);
      for (const secret of secrets) {
        assert.ok(!everything.toLowerCase().includes(secret.toLowerCase()), `viajó "${secret}"`);
      }
      const { options } = attempt.questions.find((question) => question.id === order.id)!;
      const solved = "Avisar,Acordonar,Reportar";
      assert.notEqual(options.map((option) => option.label).join(), solved);
      sortedRight += [...options].sort((x, y) => (x.id < y.id ? -1 : 1)).map((option) => option.label).join() === solved ? 1 : 0;
    }
    assert.ok(sortedRight < 8, "los identificadores no siguen el orden correcto");

    // Y aun así se puede contestar bien todo.
    const { guard, attempt } = last!;
    const [single, many, truth, steps, pairs, short, gaps] = attempt.questions;
    assert.deepEqual([short!.options, gaps!.options, gaps!.gaps], [[], [], 2]);
    assert.deepEqual([...pairs!.matchPool].sort(), ["Emergencia", "Enterado", "Repita"]);
    const idOf = (question: ExamQuestion, label: string) => question.options.find((option) => option.label === label)!.id;
    const matches = [["Clave 10", "Enterado"], ["Clave 20", "Repita"], ["Clave 30", "Emergencia"]];
    const result = await submit(guard, attempt.id, [
      pick(single, "Cliente"),
      { questionId: many!.id, selectedOptionIds: [idOf(many!, "Placas"), idOf(many!, "Gafete")] },
      pick(truth, "Verdadero"),
      { questionId: steps!.id, selectedOptionIds: ["Avisar", "Acordonar", "Reportar"].map((label) => idOf(steps!, label)) },
      { questionId: pairs!.id, matches: matches.map(([label, value]) => ({ optionId: idOf(pairs!, label!), value: value! })) },
      { questionId: short!.id, text: "EL RADIO PORTATIL." },
      { questionId: gaps!.id, texts: ["Acordonamiento", "informe"] }
    ]);
    assert.deepEqual([result.scorePercent, result.questions!.every((question) => question.correct)], [100, true]);
    assert.equal(result.questions![0]!.explanation, "Explicación reservada", "ya aprobó: aquí sí se enseña");
  });

  test("editar el examen o pausar el curso a la mitad no cambia lo que ya empezó", async () => {
    const guard = await app.user();
    const course = await app.course({ lessons: 0 });
    const quiz = await app.quiz(course.id, { questions: 3, feedbackMode: "FULL" });
    const enrollment = await app.enroll(guard.id, course.id);
    const attempt = await open(guard, quiz.id);
    const [first, second, third] = quiz.questionIds as [string, string, string];

    await app.prisma.question.update({ where: { id: first }, data: { prompt: "Otra pregunta", topic: "Nuevo" } });
    await app.prisma.questionOption.updateMany({ where: { questionId: first }, data: { isCorrect: false, label: "Cambiada" } });
    await app.prisma.question.delete({ where: { id: second } });
    await app.prisma.quiz.update({ where: { id: quiz.id }, data: { status: "ARCHIVED", passingScorePercent: 100, timeLimitSec: 60 } });
    await app.prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: "SUSPENDED" } });

    const resumed = await open(guard, quiz.id);
    assert.equal(resumed.id, attempt.id);
    assert.deepEqual(resumed.questions, attempt.questions);
    assert.deepEqual([resumed.dueAt, resumed.passingPercent], [attempt.dueAt, 80]);
    const result = await submit(guard, attempt.id, [quiz.right(first), quiz.right(second), quiz.right(third)]);
    assert.deepEqual([result.passed, result.scorePercent, result.passingPercent, result.total, result.answered], [true, 100, 80, 3, 3]);
    assert.deepEqual([result.state, result.attemptsLeft, result.courseCompleted], ["UNAVAILABLE", null, false]);
  });

  test("un intento lo lee su dueño y quien responde por él, y solo su dueño lo contesta", async () => {
    const teacher = await app.user({ roles: ["TEACHER"] });
    const manager = await app.user({ roles: ["TEACHER"] });
    const [guard, colleague] = [await app.user(), await app.user()];
    const course = await app.course({ lessons: 0, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 2, feedbackMode: "TOPICS" });
    const service = await app.service({ managerIds: [manager.id] });
    await app.prisma.serviceAssignment.create({ data: { userId: guard.id, serviceId: service.id } });
    const strangers: TestUser[] = [colleague, await app.user({ roles: ["TEACHER"] })];
    for (const person of [guard, ...strangers]) {
      await app.enroll(person.id, course.id);
    }
    const attempt = await open(guard, quiz.id);
    const target = `${attempts}/${attempt.id}`;
    const answers = [quiz.wrong(quiz.questionIds[0]!)];

    for (const stranger of strangers) {
      const api = app.as(stranger);
      assert.equal((await api.get(target)).status, 404);
      assert.equal((await api.put(`${target}/answers`, { answers })).status, 404);
      assert.equal((await api.post(`${target}/submit`)).status, 404);
      assert.equal((await api.get(`${target}/result`)).status, 404);
    }
    const responsible = [teacher, manager, await app.user({ roles: ["ADMIN"] })];
    for (const person of responsible) {
      assert.equal((await app.as(person).get(target)).body.id, attempt.id);
      assert.equal((await app.as(person).put(`${target}/answers`, { answers })).status, 403);
      assert.equal((await app.as(person).post(`${target}/submit`, { answers })).status, 403);
    }

    const mine = await submit(guard, attempt.id, answers);
    assert.deepEqual([mine.passed, mine.questions, mine.person.name], [false, null, guard.displayName]);
    for (const person of responsible) {
      const seen: ExamResult = (await app.as(person).get(`${target}/result`)).body;
      assert.deepEqual(seen.questions!.map((question) => [question.correct, question.given, question.expected]), [
        [false, "Falsa uno", "Correcta"],
        [false, "Sin contestar", "Correcta"]
      ]);
      assert.deepEqual([seen.xpDelta, seen.survey], [0, null]);
    }

    // Sin el curso asignado, el examen no existe.
    const outsider = app.as(await app.user());
    assert.equal((await outsider.get(`/quizzes/${quiz.id}/intro`)).status, 404);
    assert.equal((await outsider.post(attempts, { quizId: quiz.id })).status, 404);
    assert.equal((await outsider.post(attempts, { quizId: quiz.id, preview: true })).status, 404);
  });

  test("la respuesta correcta se enseña solo cuando ya no sirve para el siguiente intento", async () => {
    const guard = await app.user();
    const course = await app.course({ lessons: 0 });
    const quiz = await app.quiz(course.id, { questions: 2, maxAttempts: 2, feedbackMode: "FULL" });
    await app.enroll(guard.id, course.id);
    const [first, second] = quiz.questionIds as [string, string];
    const shown = (result: ExamResult) => result.questions!.map((question) => [question.correct, question.given, question.expected]);

    const failed = await submit(guard, (await open(guard, quiz.id)).id, [quiz.right(first), quiz.wrong(second)]);
    assert.deepEqual([failed.state, failed.attemptsLeft, failed.scorePercent], ["READY", 1, 50]);
    assert.deepEqual(shown(failed), [[true, "Correcta", null], [false, "Falsa uno", null]]);

    const passed = await submit(guard, (await open(guard, quiz.id)).id, [quiz.right(first), quiz.right(second)]);
    assert.deepEqual(shown(passed), [[true, "Correcta", "Correcta"], [true, "Correcta", "Correcta"]]);
    const before: ExamResult = (await app.as(guard).get(`${attempts}/${failed.attemptId}/result`)).body;
    assert.deepEqual(shown(before)[1], [false, "Falsa uno", "Correcta"]);

    await app.prisma.quiz.update({ where: { id: quiz.id }, data: { feedbackMode: "ERRORS" } });
    const errors: ExamResult = (await app.as(guard).get(`${attempts}/${failed.attemptId}/result`)).body;
    assert.deepEqual(shown(errors)[1], [false, "Falsa uno", null]);
  });

  test("la vista previa no cuenta para nada, y el personal con el curso asignado lo presenta de verdad", async () => {
    const teacher = await app.user({ roles: ["TEACHER"] });
    const course = await app.course({ lessons: 1, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 2, status: "DRAFT", lockOnFail: true, feedbackMode: "TOPICS" });
    const api = app.as(teacher);
    const intro = await api.get(`/quizzes/${quiz.id}/intro`);
    assert.deepEqual([intro.body.state, intro.body.preview], ["READY", true]);

    const attempt = await open(teacher, quiz.id, true);
    const result = await submit(teacher, attempt.id, [quiz.wrong(quiz.questionIds[0]!)]);
    assert.deepEqual([result.preview, result.passed, result.state, result.survey, result.questions?.length], [true, false, "READY", null, 2]);
    const [notices, emails, cases, person] = await Promise.all([
      app.prisma.notification.count({ where: { userId: teacher.id } }),
      app.prisma.notificationLog.count({ where: { userId: teacher.id } }),
      app.prisma.reinforcement.count({ where: { userId: teacher.id } }),
      app.prisma.user.findUniqueOrThrow({ where: { id: teacher.id } })
    ]);
    assert.deepEqual([notices, emails, cases, person.currentStreak], [0, 0, 0, 0]);

    await app.prisma.quiz.update({ where: { id: quiz.id }, data: { status: "PUBLISHED" } });
    assert.equal((await api.post(attempts, { quizId: quiz.id })).body.code, "UNAVAILABLE", "sin asignación no hay examen de verdad");
    await app.enroll(teacher.id, course.id);
    assert.equal((await api.post(attempts, { quizId: quiz.id })).body.code, "LOCKED_LESSONS", "ser instructor no quita candados");
    await app.prisma.lessonProgress.create({ data: { userId: teacher.id, lessonId: course.lessonIds[0]!, completedAt: new Date() } });
    const asks = async (query = "") => {
      const { body } = await api.get(`/quizzes/${quiz.id}/intro${query}`);
      return [body.preview, body.state];
    };
    assert.deepEqual([await asks(), await asks("?preview=1")], [[false, "READY"], [true, "READY"]]);
    const real = await open(teacher, quiz.id);
    assert.equal(real.preview, false);
    assert.deepEqual(await asks("?preview=1"), [false, "IN_PROGRESS"], "primero termina el de verdad");
    assert.equal((await submit(teacher, real.id)).state, "REINFORCEMENT");
  });
}
