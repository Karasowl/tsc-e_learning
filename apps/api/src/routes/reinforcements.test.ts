import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExamCard, ReinforcementDetail, ReinforcementRow } from "../contract.js";
import { formatDateTime } from "../lib/time.js";
import { startApp, type TestUser } from "../test/harness.js";

const DAY = 86_400_000;

const app = await startApp();
if (app) {
  type Quiz = Awaited<ReturnType<typeof app.quiz>>;
  /** Presenta el examen y falla todas menos las primeras `right`. */
  const present = async (person: TestUser, quiz: Quiz, right = 0) => {
    const api = app.as(person);
    const opened = await api.post("/quizzes/attempts", { quizId: quiz.id });
    assert.equal(opened.status, 201, JSON.stringify(opened.body));
    const answers = quiz.questionIds.map((id, index) => (index < right ? quiz.right(id) : quiz.wrong(id)));
    return (await api.post(`/quizzes/attempts/${opened.body.id}/submit`, { answers })).body;
  };
  const intro = async (person: TestUser, quiz: Quiz): Promise<ExamCard> => (await app.as(person).get(`/quizzes/${quiz.id}/intro`)).body;
  const list = async (person: TestUser, query = ""): Promise<ReinforcementRow[]> => {
    const { status, body } = await app.as(person).get(`/reinforcements${query}`);
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.total, body.items.length);
    return body.items;
  };
  const noticesOf = (person: TestUser) =>
    app.prisma.notification.findMany({
      where: { userId: person.id },
      orderBy: { createdAt: "asc" },
      select: { title: true, body: true, href: true }
    });

  test("reprobar cierra el examen, y quien refuerza lo atiende, lo programa y lo vuelve a abrir", async () => {
    const teacher = await app.user({ name: "Inés Prado", roles: ["TEACHER"] });
    const manager = await app.user({ name: "Raúl Soto", roles: ["TEACHER"] });
    const guard = await app.user({ name: "Beto Luna", phone: "5511112222" });
    const course = await app.course({ title: "Control de accesos", teacherId: teacher.id, lessons: 3 });
    const [first, second] = course.lessonIds as [string, string];
    await app.prisma.lesson.update({ where: { id: first }, data: { title: "Cómo usar el rádio" } });
    await app.prisma.lessonProgress.createMany({
      data: course.lessonIds.map((lessonId) => ({ userId: guard.id, lessonId, completedAt: new Date() }))
    });
    const service = await app.service({ managerIds: [manager.id] });
    await app.prisma.serviceAssignment.create({ data: { userId: guard.id, serviceId: service.id } });
    const quiz = await app.quiz(course.id, { questions: 4, topics: ["Bitácora", "Radio"], lockOnFail: true });
    await app.enroll(guard.id, course.id);

    const failed = await present(guard, quiz, 1);
    assert.deepEqual([failed.passed, failed.state, failed.attemptsLeft], [false, "REINFORCEMENT", 0]);
    assert.equal((await app.as(guard).post("/quizzes/attempts", { quizId: quiz.id })).body.code, "REINFORCEMENT");
    const [row] = await list(manager);
    assert.deepEqual([row!.person.name, row!.service?.id, row!.assignee?.id], ["Beto Luna", service.id, manager.id]);
    assert.deepEqual([row!.scorePercent, row!.attempts], [25, 1]);
    assert.deepEqual(row!.topics.map((topic) => [topic.topic, topic.correct]), [["Radio", 0], ["Bitácora", 1]]);
    assert.equal((await noticesOf(teacher))[0]!.href, `/gestion/refuerzos/${row!.id}`);

    const target = `/reinforcements/${row!.id}`;
    const detail: ReinforcementDetail = (await app.as(teacher).get(target)).body;
    assert.deepEqual(detail.wrongQuestions.map((question) => [question.topic, question.given, question.expected]), [
      ["Radio", "Falsa uno", "Correcta"],
      ["Bitácora", "Falsa uno", "Correcta"],
      ["Radio", "Falsa uno", "Correcta"]
    ]);
    assert.equal(detail.lessons.length, 3, "ninguna clase nombra la bitácora: van todas");
    assert.deepEqual(detail.assignees.map((person) => person.name), ["Inés Prado", "Raúl Soto"]);
    const chat = (item: ReinforcementDetail) => decodeURIComponent(item.whatsappUrl!);
    assert.ok(chat(detail).startsWith("https://wa.me/525511112222?text=Hola, Beto."));
    assert.match(chat(detail), /repasar Radio y Bitácora.*¿Cuándo te queda bien\?$/);
    await app.prisma.lesson.update({ where: { id: second }, data: { title: "La bitácora y sus errores" } });
    assert.deepEqual(((await app.as(teacher).get(target)).body as ReinforcementDetail).lessons.map((lesson) => lesson.id), [first, second]);

    // Raúl se lo pasa a Inés con fecha. Un doble toque no avisa dos veces.
    const scheduledFor = new Date(Date.now() + 2 * DAY).toISOString();
    const change = { assigneeId: teacher.id, scheduledFor };
    const changed = await Promise.all([1, 2].map(() => app.as(manager).put(target, change)));
    for (const { status, body } of changed) {
      assert.deepEqual([status, body.assignee.id, body.scheduledFor], [200, teacher.id, scheduledFor]);
    }
    const when = formatDateTime(new Date(scheduledFor));
    const mine = await noticesOf(guard);
    assert.equal(mine.length, 1);
    assert.ok(mine[0]!.body!.includes(`Inés Prado el ${when}`));
    assert.equal((await noticesOf(teacher)).filter((notice) => notice.title === "Te toca reforzar a Beto Luna").length, 1);
    assert.ok((await intro(guard, quiz)).stateText.includes(when));
    assert.ok(chat(changed[0]!.body).includes(when));

    // Lo libera dos veces la misma persona: es su propio reintento. A alguien más le dice quién fue.
    const release = { method: "EN_SITIO", notes: "Repasamos claves con su radio" };
    const released: ReinforcementDetail = (await app.as(teacher).post(`${target}/release`, release)).body;
    assert.deepEqual([released.status, released.resolvedByName], ["RELEASED", "Inés Prado"]);
    assert.deepEqual([released.method, released.notes], [release.method, release.notes]);
    assert.match(chat(released), new RegExp(`Ya puedes volver a presentar .*/cursos/${course.id}$`));
    assert.equal((await app.as(teacher).post(`${target}/release`, release)).status, 200);
    const late = await app.as(manager).post(`${target}/release`, { method: "LLAMADA" });
    assert.deepEqual([late.status, late.body.code], [409, "ALREADY_RESOLVED"]);
    assert.match(late.body.error, /Inés Prado/);
    assert.equal((await app.as(manager).put(target, { assigneeId: null })).body.code, "ALREADY_RESOLVED");
    assert.equal((await noticesOf(guard)).at(-1)!.title, `Ya puedes repetir el examen de ${course.title}`);
    assert.equal(await app.prisma.reinforcement.count({ where: { userId: guard.id } }), 1);

    // Vuelve a fallar: el caso nuevo trae la historia. Y al fin aprueba.
    assert.deepEqual([(await intro(guard, quiz)).state, (await intro(guard, quiz)).attemptsLeft], ["READY", 1]);
    await present(guard, quiz, 2);
    const [again] = await list(teacher);
    const story: ReinforcementDetail = (await app.as(teacher).get(`/reinforcements/${again!.id}`)).body;
    assert.deepEqual(story.history.map((attempt) => attempt.scorePercent), [50, 25]);
    assert.deepEqual(story.previous.map((item) => [item.id, item.notes]), [[row!.id, release.notes]]);
    assert.equal((await app.as(manager).post(`/reinforcements/${again!.id}/release`, { method: "LLAMADA" })).status, 200);
    const passed = await present(guard, quiz, 4);
    assert.deepEqual([passed.passed, passed.courseCompleted, (await list(teacher)).length], [true, true, 0]);
    assert.deepEqual((await list(teacher, "?status=RELEASED")).map((item) => item.id), [again!.id, row!.id]);
    const over: ReinforcementDetail = (await app.as(teacher).get(target)).body;
    assert.ok(chat(over).endsWith("Te escribo de TSC."), "ya usó ese intento");

    const history = await app.prisma.auditEvent.findMany({
      where: { targetId: guard.id },
      orderBy: { createdAt: "asc" },
      select: { action: true, summary: true }
    });
    assert.deepEqual(history.map((event) => event.action), ["REINFORCEMENT_CHANGED", "EXAM_RELEASED", "EXAM_RELEASED"]);
    assert.ok(history[0]!.summary.includes(`Beto Luna en "Control de accesos". Fecha: antes sin fecha, ahora ${when} Responsable: `));
    assert.ok(history[0]!.summary.endsWith("Responsable: antes Raúl Soto, ahora Inés Prado."));
    assert.match(history[1]!.summary, /Se reforzó en sitio\. Notas: Repasamos claves con su radio\.$/);
  });

  test("cada quien ve y atiende solo lo que le toca", async () => {
    const boss = await app.user({ roles: ["ADMIN"] });
    const teacher = await app.user({ roles: ["TEACHER"] });
    const stranger = await app.user({ roles: ["TEACHER"] });
    const course = await app.course({ lessons: 0, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 1, lockOnFail: true });
    const [ana, leo, gone] = [await app.user({ name: "Ana Ríos" }), await app.user({ name: "Leo Paz" }), await app.user()];
    for (const person of [ana, leo, gone, teacher]) {
      await app.enroll(person.id, course.id);
      await present(person, quiz);
    }
    await app.prisma.user.update({ where: { id: gone.id }, data: { status: "DISABLED" } });
    const names = (rows: ReinforcementRow[]) => rows.map((row) => row.person.name);

    assert.deepEqual(names(await list(teacher)), ["Ana Ríos", "Leo Paz", teacher.displayName], "primero quien lleva más tiempo");
    assert.deepEqual(names(await list(boss, "?search=rios%20ana")), ["Ana Ríos"]);
    assert.deepEqual([(await list(stranger)).length, (await list(boss, "?mine=1")).length], [0, 0]);
    assert.deepEqual(names(await list(teacher, "?mine=1")), ["Ana Ríos", "Leo Paz"], "lo suyo no lo atiende él");
    const service = await app.service();
    await app.prisma.serviceAssignment.create({ data: { userId: leo.id, serviceId: service.id } });
    assert.deepEqual(names(await list(boss, `?serviceId=${service.id}&courseId=${course.id}`)), ["Leo Paz"]);

    const [case1, , own] = await list(teacher);
    const target = `/reinforcements/${case1!.id}`;
    for (const response of [
      await app.as(stranger).get(target),
      await app.as(stranger).put(target, { assigneeId: stranger.id }),
      await app.as(stranger).post(`${target}/release`, { method: "LLAMADA" })
    ]) {
      assert.equal(response.status, 404);
    }
    assert.equal((await app.as(teacher).post(`/reinforcements/${own!.id}/release`, { method: "LLAMADA" })).status, 403);
    const wrong = async (person: TestUser, caseId: string) =>
      ((await app.as(person).get(`/reinforcements/${caseId}`)).body as ReinforcementDetail).wrongQuestions.length;
    assert.equal(await wrong(teacher, own!.id), 1, "el curso es suyo: ya sabe las respuestas");
    // Un supervisor que toma el curso de alguien más no lee en su propio caso lo que le van a preguntar.
    const supervisor = await app.user({ roles: ["TEACHER"] });
    const post = await app.service({ managerIds: [supervisor.id] });
    await app.prisma.serviceAssignment.create({ data: { userId: supervisor.id, serviceId: post.id } });
    await app.enroll(supervisor.id, course.id);
    await present(supervisor, quiz);
    const [his] = await list(supervisor);
    assert.deepEqual([his!.person.id, await wrong(supervisor, his!.id), await wrong(teacher, his!.id)], [supervisor.id, 0, 1]);
    const past = new Date(Date.now() - 2 * DAY);
    const invalid = [
      { assigneeId: stranger.id },
      { assigneeId: leo.id },
      { scheduledFor: past.toISOString() },
      { scheduledFor: "2099-01-01T12:00:00Z" },
      { scheduledFor: "mañana" }
    ];
    for (const change of invalid) {
      const response = await app.as(teacher).put(target, change);
      assert.deepEqual([response.status, Object.keys(response.body.fields)], [400, Object.keys(change)]);
    }
    // Una cita que ya pasó no impide pasárselo a alguien más.
    await app.prisma.reinforcement.update({ where: { id: case1!.id }, data: { scheduledFor: past } });
    assert.equal((await app.as(teacher).put(target, { assigneeId: boss.id, scheduledFor: past.toISOString() })).body.assignee.id, boss.id);

    // Dos personas lo liberan a la vez: vale una y se abre un solo intento.
    const both = await Promise.all([boss, teacher].map((person) => app.as(person).post(`${target}/release`, { method: "PLATAFORMA" })));
    assert.deepEqual(both.map((response) => response.status).sort(), [200, 409]);
    assert.equal((await noticesOf(ana)).filter((notice) => notice.title.startsWith("Ya puedes repetir")).length, 1);
    await present(ana, quiz);
    assert.equal((await intro(ana, quiz)).state, "REINFORCEMENT");
  });

  test("el examen de quien reprobó sigue cerrado aunque se pause el curso o se retire el examen", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const guard = await app.user({ name: "Caro Vela" });
    const course = await app.course({ lessons: 0 });
    const quiz = await app.quiz(course.id, { questions: 1, lockOnFail: true });
    const { id } = await app.enroll(guard.id, course.id);
    const bulk = (action: string) => app.as(admin).post("/assignments/bulk", { action, ids: [id] });
    const put = (status: string) => app.as(admin).put(`/admin/quizzes/${quiz.id}`, { status });
    const open = async () => app.as(guard).post("/quizzes/attempts", { quizId: quiz.id });
    const cases = async () => (await list(admin, "?search=caro")).map((row) => row.id);

    await present(guard, quiz);
    const [first] = await cases();
    const detours = [
      ["pausar y retomar", () => bulk("PAUSE"), () => bulk("RESUME")],
      ["archivar y publicar", () => app.as(admin).delete(`/admin/quizzes/${quiz.id}`), async () => [await put("DRAFT"), await put("PUBLISHED")][1]!]
    ] as const;
    for (const [name, away, back] of detours) {
      assert.equal((await away()).status, 200, name);
      assert.deepEqual(await cases(), [], name);
      assert.equal((await back()).status, 200, name);
      // Es el mismo caso, con su historia, y no uno nuevo.
      assert.deepEqual([await cases(), (await intro(guard, quiz)).state, (await open()).body.code], [[first], "REINFORCEMENT", "REINFORCEMENT"], name);
    }

    // Ya liberado no se vuelve a cerrar, y lo que se reprueba con el curso en pausa espera cerrado.
    assert.equal((await app.as(admin).post(`/reinforcements/${first}/release`, { method: "LLAMADA" })).status, 200);
    await bulk("PAUSE");
    await bulk("RESUME");
    assert.equal((await intro(guard, quiz)).state, "READY");
    const { body: attempt } = await open();
    await bulk("PAUSE");
    const failed = await app.as(guard).post(`/quizzes/attempts/${attempt.id}/submit`, { answers: [quiz.wrong(quiz.questionIds[0]!)] });
    assert.deepEqual([failed.body.passed, await cases()], [false, []]);
    await bulk("RESUME");
    assert.deepEqual([(await cases()).length, (await intro(guard, quiz)).state], [1, "REINFORCEMENT"]);
  });

  test("a quien se le acabaron los intentos sin que se cerrara el examen se le abre uno más", async () => {
    const teacher = await app.user({ roles: ["TEACHER"] });
    const guard = await app.user();
    const course = await app.course({ lessons: 0, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 2, maxAttempts: 1, topics: ["Radio"] });
    await app.enroll(guard.id, course.id);
    const target = `/quizzes/${quiz.id}/release`;
    const api = app.as(teacher);
    assert.equal((await api.post(target, { userId: guard.id })).body.code, "READY");
    assert.equal((await present(guard, quiz)).state, "NO_ATTEMPTS");
    assert.equal((await list(teacher)).length, 0, "sin cierre no hay caso");

    const outsider = await app.user({ roles: ["TEACHER"] });
    assert.equal((await app.as(outsider).post(target, { userId: guard.id })).status, 404);
    assert.equal((await api.post(target, { userId: (await app.user()).id })).status, 404);
    const taps = await Promise.all([1, 2, 3].map(() => api.post(target, { userId: guard.id, notes: "Lo repasamos por teléfono" })));
    assert.deepEqual(taps.map((response) => response.status).sort(), [200, 409, 409]);
    const card = await intro(guard, quiz);
    assert.deepEqual([card.state, card.attemptsLeft], ["READY", 1]);
    assert.equal((await noticesOf(guard)).length, 1);
    const [solved] = await list(teacher, "?status=RELEASED");
    assert.deepEqual([solved!.method, solved!.notes], [null, "Lo repasamos por teléfono"]);
    assert.deepEqual([solved!.topics.length, solved!.attemptId !== null], [1, true]);

    await present(guard, quiz);
    assert.equal((await intro(guard, quiz)).state, "NO_ATTEMPTS");
    assert.equal((await api.post(target, { userId: guard.id })).status, 200);
    assert.equal((await intro(guard, quiz)).state, "READY");
  });
}
