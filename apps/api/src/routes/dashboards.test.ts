/** Los tres tableros, con exámenes presentados de verdad y con el volumen de una empresa grande. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import type { AdminDashboard, ExamAttempt, ExamResult, InstructorDashboard, ServiceRow, SuperadminDashboard, TaskItem } from "../contract.js";
import { monthPoints } from "../lib/dashboard-activity.js";
import { releaseReinforcement } from "../lib/reinforcement.js";
import { startApp, type TestUser } from "../test/harness.js";

const at = (days: number) => new Date(Date.now() + days * 86_400_000);

const app = await startApp();
if (app) {
  const { prisma } = app;

  const board = async <Board>(user: TestUser, path: "instructor" | "admin" | "superadmin"): Promise<Board> => {
    const { status, body } = await app.as(user).get(`/dashboard/${path}`);
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  };
  const summary = (tasks: TaskItem[]) => tasks.map((task) => `${task.key} ${task.count}`);

  /** Presenta el examen completo, todo bien o todo mal. */
  const take = async (guard: TestUser, quizId: string, right: boolean): Promise<ExamResult> => {
    const opened = await app.as(guard).post("/quizzes/attempts", { quizId });
    assert.equal(opened.status, 201, JSON.stringify(opened.body));
    const attempt: ExamAttempt = opened.body;
    const answers = attempt.questions.map((question) => ({
      questionId: question.id,
      selectedOptionIds: [question.options.find((option) => option.label === (right ? "Correcta" : "Falsa uno"))!.id]
    }));
    const { status, body } = await app.as(guard).post(`/quizzes/attempts/${attempt.id}/submit`, { answers });
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  };

  const root = await app.user({ name: "Sara Vidal", roles: ["SUPERADMIN"] });
  const admin = await app.user({ name: "Olga Ríos", roles: ["ADMIN"] });
  const raul = await app.user({ name: "Raúl Ibarra", roles: ["TEACHER"] });
  const ines = await app.user({ name: "Inés Coto", roles: ["TEACHER"] });
  const [ana, beto, carla] = [await app.user({ name: "Ana Solís" }), await app.user({ name: "Beto Luna" }), await app.user({ name: "Carla Ruiz" })];
  const rounds = await app.course({ title: "Rondines", lessons: 0, teacherId: raul.id });
  const access = await app.course({ title: "Accesos", lessons: 0, teacherId: ines.id });
  const quiz = await app.quiz(rounds.id, { questions: 4, topics: ["Radio", "Llaves"], lockOnFail: true });
  const plant = await app.service({ name: "Planta Norte", clientName: "Aceros Lira", managerIds: [raul.id], courseIds: [access.id] });
  const tower = await app.service({ name: "Torre Sur", clientName: "Grupo Encino", managerIds: [ines.id], courseIds: [access.id] });
  await prisma.serviceAssignment.createMany({ data: [{ userId: ana.id, serviceId: plant.id }, { userId: carla.id, serviceId: tower.id }] });

  test("el instructor ve lo suyo, y de eso solo lo que puede resolver", async () => {
    // Ana reprueba con Raúl y se atrasa en un curso ajeno, pero es de su servicio. Carla no es de él.
    await app.enroll(ana.id, rounds.id);
    await app.enroll(ana.id, access.id, { expiresAt: at(-2) });
    await app.enroll(beto.id, rounds.id, { expiresAt: at(3) });
    await app.enroll(carla.id, access.id, { expiresAt: at(-2) });
    await take(ana, quiz.id, false);
    const session = { status: "SCHEDULED", createdById: admin.id } as const;
    await prisma.trainingSession.createMany({
      data: [
        { ...session, title: "Recorrido", instructorId: raul.id, startsAt: at(1) },
        { ...session, title: "Ya se dio", serviceId: plant.id, startsAt: at(-3), durationMin: 60 },
        { ...session, title: "De alguien más", instructorId: ines.id, startsAt: at(1) }
      ]
    });

    const mine = await board<InstructorDashboard>(raul, "instructor");
    assert.deepEqual(summary(mine.tasks), ["reinforcements 1", "overdue 1", "sessions-unclosed 1", "due-week 1", "orders-missing 1"]);
    assert.deepEqual(mine.compliance, { assigned: 3, accredited: 0, percent: 0, light: "RED", people: 2, overdue: 1, reinforcement: 1 });
    assert.deepEqual(mine.courses.map((course) => [course.title, course.people, course.canEdit]), [["Rondines", 2, true]]);
    assert.deepEqual(mine.services.map((service) => service.name), ["Planta Norte"]);
    assert.deepEqual(mine.sessions.map((row) => row.title), ["Recorrido"]);
    assert.deepEqual(mine.topics.map((topic) => [topic.topic, topic.percent]), [["Llaves", 0], ["Radio", 0]]);
    assert.deepEqual(mine.reinforcements.map((row) => [row.person.name, row.course.title]), [["Ana Solís", "Rondines"]]);
    assert.deepEqual(
      mine.recent.map(({ title, detail, href, tone }) => ({ title, detail, href, tone })),
      [
        {
          title: 'Ana Solís reprobó "Rondines"',
          detail: "Sacó 0% y el mínimo es 80%",
          href: `/gestion/refuerzos/${mine.reinforcements[0]!.id}`,
          tone: "RED"
        }
      ]
    );
    assert.equal(mine.survey, null);

    // Sin permiso para resolverlo no se le pide, y ningún enlace lo lleva a donde no puede entrar.
    const allow = (permissions: Prisma.UserUpdateInput["permissions"]) =>
      prisma.user.update({ where: { id: raul.id }, data: { permissions: permissions!, permissionsSetAt: new Date() } });
    await allow(["PEOPLE_VIEW"]);
    const reader = await board<InstructorDashboard>(raul, "instructor");
    assert.deepEqual([reader.tasks, reader.reinforcements, reader.recent[0]!.href], [[], [], `/gestion/personas/${ana.id}`]);
    await allow([]);
    assert.deepEqual((await board<InstructorDashboard>(raul, "instructor")).recent, []);
    await prisma.user.update({ where: { id: raul.id }, data: { permissions: [], permissionsSetAt: null } });

    const denied = async (user: TestUser | null, path: string) => (await app.as(user).get(`/dashboard/${path}`)).status;
    assert.deepEqual(
      [
        await denied(null, "instructor"),
        await denied(ana, "instructor"),
        await denied(ana, "admin"),
        await denied(raul, "admin"),
        await denied(raul, "superadmin"),
        await denied(admin, "superadmin")
      ],
      [401, 403, 403, 403, 403, 403]
    );
  });

  test("administración ve cada pendiente en orden, con el mismo número que enseña su lista", async () => {
    const gone = await app.user({ name: "Memo Paz", status: "DISABLED" });
    await app.enroll(gone.id, rounds.id, { expiresAt: at(-9), reinforcementPending: true });
    await prisma.reinforcement.create({ data: { userId: gone.id, courseId: rounds.id, quizId: quiz.id, topics: [], createdAt: at(-40) } });
    await app.user({ name: "Nora Gil", status: "INVITED" });

    const done = (days: number, until: number) => ({
      status: "COMPLETED" as const,
      progressPercent: 100,
      completedAt: at(days),
      accreditedAt: at(days),
      accreditedUntil: at(until)
    });
    await app.enroll(beto.id, access.id, done(-300, 10));
    await app.enroll((await app.user({ name: "Pía Mora" })).id, access.id, done(-400, -5));
    const practice = await app.course({ title: "Uso del extintor", lessons: 0, requiresSession: true });
    await app.enroll(beto.id, practice.id);
    await app.course({ title: "Por aprobar", status: "IN_REVIEW", teacherId: raul.id, reviewNote: "Ya quedó" });
    await app.course({ title: "Regresado", status: "DRAFT", teacherId: admin.id, reviewNote: "Falta el examen" });
    await app.course({ title: "A medias", status: "DRAFT", teacherId: admin.id });
    const mail = { eventType: "ANNOUNCEMENT_PUBLISHED", payload: {}, status: "FAILED" } as const;
    await prisma.notificationLog.createMany({ data: [mail, { ...mail, createdAt: at(-20) }, { ...mail, status: "SENT" }] });

    const { tasks, compliance } = await board<AdminDashboard>(admin, "admin");
    assert.deepEqual(summary(tasks), [
      "reinforcements 1",
      "overdue 2",
      "expired 1",
      "sessions-unclosed 1",
      "certificates-pending 1",
      "due-week 1",
      "sessions-waiting 1",
      "orders-missing 2",
      "courses-review 1",
      "courses-returned 1",
      "expiring 1",
      "emails-failed 1",
      "people-invited 1"
    ]);
    assert.equal(tasks.find((task) => task.key === "courses-returned")!.href, `/gestion/cursos?status=RETURNED&teacherId=${admin.id}`);
    assert.deepEqual([...new Set(tasks.map((task) => task.tone))], ["RED", "YELLOW", "INFO"]);
    assert.deepEqual([compliance.assigned, compliance.accredited, compliance.percent, compliance.people], [7, 1, 14, 4]);

    // Cada tarea se compara con la lista que abre.
    const list = async (path: string) => (await app.as(admin).get(path)).body;
    const count = new Map(tasks.map((task) => [task.href, task.count]));
    const compared: string[] = [];
    for (const [href, shown] of count) {
      const [screen, query] = href.split("?");
      const path = { "/gestion/refuerzos": "/reinforcements", "/gestion/asignaciones": "/assignments", "/gestion/personas": "/people" }[screen!];
      if (path) {
        assert.equal((await list(`${path}?${query ?? ""}`)).total, shown, href);
        compared.push(href);
      }
    }
    assert.equal(compared.length, 7);
    // Las que ya pasaron y nadie ha cerrado salen primero en su lista.
    assert.equal((await list("/sessions?status=SCHEDULED")).items[0].title, "Ya se dio");
    assert.equal((await list("/certificates/pending")).length, count.get("/gestion/constancias?vista=pendientes"));
    const services: ServiceRow[] = await list("/services?status=ACTIVE");
    assert.equal(services.filter((row) => row.siteOrders === "MISSING").length, count.get("/gestion/servicios?consignas=MISSING"));

    const limited = await app.user({ roles: ["ADMIN"], permissions: ["COURSES_PUBLISH"] });
    assert.deepEqual((await board<AdminDashboard>(limited, "admin")).tasks, []);
  });

  test("lo último que pasó sale una sola vez, y la superadministración ve además quién usa la plataforma", async () => {
    const before = await board<SuperadminDashboard>(root, "superadmin");
    // Raúl refuerza a Ana y ella acredita. Olga emite a mano la constancia que faltaba.
    const [pending] = (await board<InstructorDashboard>(raul, "instructor")).reinforcements;
    await prisma.$transaction((tx) =>
      releaseReinforcement(tx, { id: pending!.id, method: "LLAMADA", notes: "No contestaba el radio", resolvedById: raul.id, now: new Date() })
    );
    const passed = await take(ana, quiz.id, true);
    assert.ok(passed.certificate);
    const issued = await app.as(admin).post("/certificates", { userId: beto.id, courseId: access.id });
    assert.equal(issued.status, 201, JSON.stringify(issued.body));

    const { recent, ...after } = await board<SuperadminDashboard>(root, "superadmin");
    assert.deepEqual(recent.slice(0, 4).map((item) => [item.tone, item.title, item.detail, item.href]), [
      ["INFO", "Se emitió la constancia de Beto Luna", `Accesos, folio ${issued.body.folio}`, `/constancias/${issued.body.id}`],
      ["GREEN", 'Ana Solís acreditó "Rondines"', "Sacó 100% y ya tiene su constancia", `/gestion/personas/${ana.id}`],
      ["INFO", "Raúl Ibarra reforzó a Ana Solís", "Rondines, por llamada", `/gestion/refuerzos/${pending!.id}`],
      ["RED", 'Ana Solís reprobó "Rondines"', "Sacó 0% y el mínimo es 80%", `/gestion/refuerzos/${pending!.id}`]
    ]);
    assert.equal(new Set(recent.map((item) => item.id)).size, recent.length);
    assert.equal(JSON.stringify(recent).includes("No contestaba"), false);

    assert.deepEqual(after.people, { active: 9, invited: 1, disabled: 1, admins: 3, instructors: 2 });
    assert.deepEqual(after.clients.map((client) => [client.name, client.compliance.percent]), [["Aceros Lira", 0], ["Grupo Encino", 0]]);
    assert.deepEqual(
      after.instructors.map(({ instructor, ...row }) => [instructor.name, row]),
      [
        ["Inés Coto", { courses: 1, people: 4, passRate: null, survey: null, openReinforcements: 0 }],
        ["Raúl Ibarra", { courses: 2, people: 2, passRate: 50, survey: null, openReinforcements: 0 }]
      ]
    );
    const results = after.courses.find((row) => row.course.id === rounds.id)!;
    assert.deepEqual([results.compliance.percent, results.averageScore, results.failed], [50, 100, 1]);
    // Va primero por sus reprobados, aunque otros cursos tengan peor cumplimiento.
    assert.equal(after.courses[0], results);
    assert.deepEqual([after.usage.attemptsWeek, after.usage.certificatesMonth], [2, before.usage.certificatesMonth + 2]);

    // Una persona cuenta una vez, haga lo que haga: hace 10 días entró y hace 2 tomó una clase.
    const [lesson] = (await app.course({ lessons: 1 })).lessonIds;
    await prisma.user.update({ where: { id: carla.id }, data: { lastLoginAt: at(-10) } });
    const entered = (await board<SuperadminDashboard>(root, "superadmin")).usage;
    assert.deepEqual([entered.activeWeek, entered.activeMonth], [after.usage.activeWeek, after.usage.activeMonth + 1]);
    await prisma.lessonProgress.create({ data: { userId: carla.id, lessonId: lesson!, lastSeenAt: at(-2) } });
    const studied = (await board<SuperadminDashboard>(root, "superadmin")).usage;
    assert.deepEqual([studied.activeWeek, studied.activeMonth], [entered.activeWeek + 1, entered.activeMonth]);
    // Sin cuenta activa ya no cuenta: se dice "13 de 31 cuentas activas" y no pueden salir más que las que hay.
    await prisma.user.update({ where: { id: carla.id }, data: { status: "DISABLED" } });
    const left = (await board<SuperadminDashboard>(root, "superadmin")).usage;
    assert.deepEqual([left.activeWeek, left.activeMonth], [entered.activeWeek, entered.activeMonth - 1]);
  });

  test("los meses se cortan a la medianoche de México, con los que están en cero", async () => {
    const accredited = (userId: string, completedAt: string) =>
      app.enroll(userId, rounds.id, { status: "COMPLETED", completedAt: new Date(completedAt), cycle: 2 });
    const [first, second] = [await app.user(), await app.user()];
    // 30 de noviembre a las 11:30 de la noche, y media hora después de que empieza diciembre.
    await accredited(first.id, "2030-12-01T05:30:00.000Z");
    await accredited(second.id, "2030-12-01T06:30:00.000Z");
    // La vuelta anterior de quien ya renovó también pasó ese mes.
    await prisma.enrollmentCycle.create({
      data: { userId: first.id, courseId: rounds.id, cycle: 1, enrolledAt: new Date("2030-10-01T18:00:00.000Z"), completedAt: new Date("2030-10-02T18:00:00.000Z") }
    });
    const failed = { quizId: quiz.id, userId: second.id, status: "FAILED" as const, submittedAt: new Date("2030-12-05T18:00:00.000Z") };
    await prisma.quizAttempt.createMany({ data: [failed, { ...failed, preview: true }] });

    assert.deepEqual(await monthPoints(new Date("2031-02-01T06:00:00.000Z")), [
      { month: "2030-09", accredited: 0, failed: 0, people: 0 },
      { month: "2030-10", accredited: 1, failed: 0, people: 1 },
      { month: "2030-11", accredited: 1, failed: 0, people: 1 },
      { month: "2030-12", accredited: 1, failed: 1, people: 1 },
      { month: "2031-01", accredited: 0, failed: 0, people: 0 },
      { month: "2031-02", accredited: 0, failed: 0, people: 0 }
    ]);
  });

  test("con 2,000 personas, 20 cursos y 20,000 asignaciones contestan en menos de segundo y medio", async () => {
    const quizzes: Array<{ courseId: string; quizId: string }> = [];
    for (let index = 0; index < 20; index += 1) {
      const course = await app.course({ lessons: 0, teacherId: index % 2 === 0 ? raul.id : ines.id });
      quizzes.push({ courseId: course.id, quizId: (await app.quiz(course.id, { questions: 0 })).id });
    }
    const services = Array.from({ length: 40 }, (_, index) => ({ id: `servicio-${index}`, name: `Servicio ${index}`, clientId: plant.clientId }));
    await prisma.service.createMany({ data: services });
    await prisma.serviceManager.createMany({ data: services.slice(0, 8).map(({ id }) => ({ serviceId: id, userId: raul.id })) });
    await prisma.serviceCourse.createMany({
      data: services.flatMap(({ id }) => quizzes.slice(0, 10).map(({ courseId }) => ({ serviceId: id, courseId })))
    });
    const people = Array.from({ length: 2000 }, (_, index) => ({ id: `persona-${index}`, displayName: `Colaborador ${index}`, status: "ACTIVE" as const }));
    await prisma.user.createMany({ data: people });
    await prisma.serviceAssignment.createMany({ data: people.map(({ id }, index) => ({ userId: id, serviceId: `servicio-${index % 40}` })) });

    // De cada 10 asignaciones, 7 están acreditadas, una se atrasó, una reprobó y otra va a tiempo.
    const facts = people.flatMap(({ id: userId }, person) =>
      quizzes.slice(person % 11, (person % 11) + 10).map((exam, index) => ({ ...exam, userId, turn: (person + index) % 10, when: at(-((person * 3 + index) % 170)) }))
    );
    assert.equal(facts.length, 20_000);
    await prisma.enrollment.createMany({
      data: facts.map(({ userId, courseId, turn, when }) =>
        turn < 7
          ? { userId, courseId, status: "COMPLETED" as const, completedAt: when, accreditedAt: when, accreditedUntil: at(200), scorePercent: 90 }
          : { userId, courseId, expiresAt: at(turn === 7 ? -5 : 5), reinforcementPending: turn === 8 }
      )
    });
    const topicScores = ["Radio", "Llaves", "Bitácora"].map((topic) => ({ topic, correct: 2, total: 3 }));
    await prisma.quizAttempt.createMany({
      data: facts
        .filter(({ turn }) => turn < 7 || turn === 8)
        .map(({ userId, quizId, turn, when }) => ({ userId, quizId, topicScores, status: turn < 7 ? ("PASSED" as const) : ("FAILED" as const), submittedAt: when }))
    });
    await prisma.reinforcement.createMany({
      data: facts.filter(({ turn }) => turn === 8).map(({ userId, courseId, quizId }) => ({ userId, courseId, quizId, topics: [], assigneeId: raul.id }))
    });
    await prisma.certificate.createMany({
      data: facts
        .filter(({ turn }) => turn < 7)
        .map(({ userId, courseId, when }, index) => ({ userId, courseId, folio: `F-${index}`, verificationCode: `V-${index}`, pdfStorageKey: "", issuedAt: when }))
    });
    // La base hace esto sola al rato de recibir tantos renglones.
    await prisma.$executeRaw`ANALYZE`;

    for (const [user, path] of [[raul, "instructor"], [admin, "admin"], [root, "superadmin"]] as const) {
      const times: number[] = [];
      for (let round = 0; round < 3; round += 1) {
        const start = performance.now();
        const { tasks } = await board<AdminDashboard>(user, path);
        times.push(performance.now() - start);
        assert.ok(tasks[0]!.count > 100);
      }
      // La mejor de tres: la máquina puede estar ocupada con las demás pruebas.
      assert.ok(Math.min(...times) < 1500, `${path}: ${times.map(Math.round).join(", ")} ms`);
    }
  });
}
