import assert from "node:assert/strict";
import { test } from "node:test";
import type { AssignmentAction, AssignmentRow, AssignmentsPage, TrainingStatus } from "../contract.js";
import { syncPeople } from "../lib/assignments.js";
import { transaction } from "../lib/notify.js";
import { endOfLocalDay, localDayKey } from "../lib/time.js";
import { startApp, type TestUser } from "../test/harness.js";

const app = await startApp();
const DAY = 86_400_000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

if (app) {
  const { prisma } = app;
  const enrollmentOf = (userId: string, courseId: string) =>
    prisma.enrollment.findUnique({ where: { userId_courseId: { userId, courseId } } });
  const noticesOf = (userId: string) => prisma.notification.count({ where: { userId } });
  const bulk = (user: TestUser, action: AssignmentAction, ids: string[], extra: object = {}) =>
    app.as(user).post("/assignments/bulk", { action, ids, ...extra });
  const lastEvent = () => prisma.auditEvent.findFirstOrThrow({ orderBy: { createdAt: "desc" } });

  test("un instructor asigna sus cursos a quien sea, y los de los demás solo a la gente de sus servicios", async () => {
    const teacher = await app.user({ roles: ["TEACHER"], permissions: ["ASSIGNMENTS_MANAGE"] });
    const own = await app.course({ title: "Rondines", teacherId: teacher.id, defaultDueDays: 10 });
    const [foreign, draft] = [await app.course({ title: "Ajeno" }), await app.course({ title: "Radio", teacherId: teacher.id, status: "DRAFT" })];
    const [mine, other] = [await app.service({ managerIds: [teacher.id] }), await app.service()];
    const [ana, beto, gone] = [await app.user({ name: "Ana Paz" }), await app.user({ name: "Beto Paz" }), await app.user({ name: "Caro Baja", status: "DISABLED" })];
    await prisma.serviceAssignment.createMany({
      data: [{ userId: beto.id, serviceId: mine.id }, { userId: gone.id, serviceId: mine.id }]
    });
    const assign = (body: object) => app.as(teacher).post("/assignments", body);

    // Dos toques seguidos: una sola asignación y un solo aviso.
    const body = { courseIds: [own.id, draft.id], userIds: [ana.id], serviceIds: [mine.id] };
    const twice = await Promise.all([assign(body), assign(body)]);
    assert.deepEqual(twice.map((item) => item.body.created).sort(), [0, 2]);
    const first = twice.find((item) => item.body.created === 2)!.body;
    assert.deepEqual(first.unpublished, ["Radio"]);
    assert.equal(first.message, "Rondines quedó asignado a 2 personas. Radio no se asignó porque no está publicado.");
    assert.deepEqual([await noticesOf(ana.id), await noticesOf(beto.id), await noticesOf(gone.id)], [1, 1, 0]);
    assert.equal((await enrollmentOf(ana.id, own.id))?.expiresAt?.toISOString(), endOfLocalDay(new Date(), 10).toISOString());

    // El servicio no pide ese curso, pero la siguiente puesta al día no se lo quita a su gente.
    await transaction((tx) => syncPeople(tx, { userIds: [beto.id], actorId: null, now: new Date() }));
    assert.equal((await enrollmentOf(beto.id, own.id))?.status, "ACTIVE");

    const catalog = await assign({ courseIds: [foreign.id], userIds: [beto.id] });
    assert.deepEqual([catalog.status, catalog.body.created], [200, 1]);

    const again = await assign({ courseIds: [own.id], userIds: [ana.id] });
    assert.deepEqual([again.body.already, again.body.message], [1, "Ana Paz ya tenía Rondines."]);

    const rejected = [
      [{ courseIds: [foreign.id], userIds: [ana.id, beto.id] }, 403],
      [{ courseIds: ["no-existe"], userIds: [ana.id] }, 404],
      [{ courseIds: [own.id], serviceIds: [other.id] }, 404],
      [{ courseIds: [own.id], everyone: true }, 403],
      [{ courseIds: [own.id] }, 400],
      [{ courseIds: [own.id], userIds: [gone.id] }, 400],
      [{ courseIds: [own.id], userIds: [ana.id], dueAt: daysFromNow(-2).toISOString() }, 400],
      // Registrar una capacitación pide otro permiso.
      [{ courseIds: [own.id], userIds: [ana.id], trainedAt: daysFromNow(-1).toISOString() }, 403]
    ] as const;
    for (const [input, status] of rejected) {
      assert.equal((await assign(input)).status, status, JSON.stringify(input));
    }
    const several = await app.as(await app.user({ roles: ["ADMIN"] })).post("/assignments", { courseIds: [own.id, foreign.id], userIds: [ana.id] });
    assert.equal(several.body.message, "1 curso asignado a Ana Paz. 1 ya lo tenía.");
  });

  test("asignar a quien ya tomó la capacitación en sitio la deja registrada a nombre de quien imparte", async () => {
    const [admin, teacher] = [await app.user({ roles: ["ADMIN"] }), await app.user({ roles: ["TEACHER"] })];
    const course = await app.course({ title: "Extintores", teacherId: teacher.id, requiresSession: true, defaultDueDays: 15 });
    const [fresh, waiting, done, lapsed] = [await app.user(), await app.user(), await app.user(), await app.user()];
    await app.enroll(waiting.id, course.id, { dueDays: 15 });
    await app.enroll(done.id, course.id, { status: "COMPLETED", completedAt: new Date(), progressPercent: 100 });
    await app.enroll(lapsed.id, course.id, { status: "COMPLETED", completedAt: daysFromNow(-400), accreditedUntil: daysFromNow(-35) });
    const everyone = await prisma.user.count({ where: { status: { not: "DISABLED" }, roles: { some: { role: "STUDENT" } } } });

    const day = localDayKey(daysFromNow(-3));
    const response = await app.as(admin).post("/assignments", { courseIds: [course.id], everyone: true, trainedAt: day });
    const { created, renewed, already, message } = response.body;
    assert.deepEqual([created, renewed, already], [everyone - 3, 1, 2]);
    assert.equal(
      message,
      `Extintores quedó asignado a ${everyone - 2} personas. 2 personas ya lo tenían. ` +
        "Quedó registrada la capacitación en 1 asignación que ya estaba abierta."
    );
    for (const person of [fresh, waiting, lapsed]) {
      // Un solo aviso con todo: que ya la tomó y hasta cuándo tiene.
      assert.equal(await noticesOf(person.id), 1);
      const enrollment = (await enrollmentOf(person.id, course.id))!;
      assert.deepEqual([localDayKey(enrollment.trainedAt!), enrollment.trainedById], [day, teacher.id]);
      assert.equal(enrollment.expiresAt?.toISOString(), endOfLocalDay(daysFromNow(-3), 15).toISOString());
    }
    assert.equal((await enrollmentOf(done.id, course.id))?.trainedAt, null);
    const future = { courseIds: [course.id], userIds: [fresh.id], trainedAt: localDayKey(daysFromNow(2)) };
    assert.equal((await app.as(admin).post("/assignments", future)).status, 400);
  });

  test("antes de asignar dice a cuántos les llega, y son los mismos a los que les llega", async () => {
    const [admin, manager] = [await app.user({ roles: ["ADMIN"] }), await app.user({ roles: ["TEACHER"], permissions: ["ASSIGNMENTS_MANAGE"] })];
    const [course, second, draft] = [await app.course(), await app.course(), await app.course({ status: "DRAFT" })];
    const [one, two] = [await app.service({ managerIds: [manager.id] }), await app.service()];
    const people: Record<string, string> = {};
    const cases = {
      nuevo: null,
      abierto: { status: "ACTIVE" },
      tarde: { status: "EXPIRED", expiresAt: daysFromNow(-3) },
      vigente: { status: "COMPLETED", completedAt: daysFromNow(-9), accreditedUntil: daysFromNow(90) },
      vencido: { status: "COMPLETED", completedAt: daysFromNow(-400), accreditedUntil: daysFromNow(-35) },
      pausa: { status: "SUSPENDED" }
    } as const;
    for (const [name, enrollment] of Object.entries(cases)) {
      const person = await app.user({ name });
      people[name] = person.id;
      // Trabaja en los dos servicios y cuenta una vez.
      await prisma.serviceAssignment.createMany({ data: [one, two].map((service) => ({ userId: person.id, serviceId: service.id })) });
      if (enrollment) {
        await app.enroll(person.id, course.id, enrollment);
      }
    }
    const reach = (user: TestUser, courses: Array<{ id: string }>, services: Array<{ id: string }>) =>
      app.as(user).get(`/assignments/reach?courseIds=${courses.map((item) => item.id)}&serviceIds=${services.map((item) => item.id)}`);

    assert.deepEqual((await reach(admin, [course], [one, two])).body, { people: 6, receive: 3 });
    const chosen = `/assignments/reach?courseIds=${course.id}&userIds=${people.nuevo},${people.abierto}`;
    assert.deepEqual((await app.as(admin).get(chosen)).body, { people: 2, receive: 1 });
    // Con otro curso que nadie tiene, a todos les llega algo. Uno sin publicar no se le asigna a nadie.
    assert.deepEqual((await reach(admin, [course, second], [one])).body, { people: 6, receive: 6 });
    assert.deepEqual((await reach(admin, [draft], [one])).body, { people: 6, receive: 0 });
    assert.deepEqual([(await reach(manager, [course], [one])).status, (await reach(manager, [course], [two])).status], [200, 404]);
    assert.equal((await app.as(manager).get(`/assignments/reach?courseIds=${course.id}&everyone=1`)).status, 403);

    const { created, resumed, renewed } = (await app.as(admin).post("/assignments", { courseIds: [course.id], serviceIds: [one.id, two.id] })).body;
    assert.deepEqual([created, resumed, renewed], [1, 1, 1]);
    assert.deepEqual((await reach(admin, [course], [one, two])).body, { people: 6, receive: 0 });
    const everyone = (await app.as(admin).get(`/assignments/reach?courseIds=${second.id}&everyone=1`)).body;
    assert.deepEqual([everyone.people, everyone.receive], [everyone.people, everyone.people]);
  });

  test("quien tiene gente a su cargo escoge cualquier curso publicado y abre sus clases, y quien no, solo los suyos", async () => {
    const [boss, loner] = [await app.user({ roles: ["TEACHER"] }), await app.user({ roles: ["TEACHER"] })];
    const reader = await app.user({ roles: ["TEACHER"], permissions: ["PEOPLE_VIEW"] });
    await app.service({ managerIds: [boss.id, reader.id] });
    const [mine, theirs, draft] = [
      await app.course({ title: "Propio en borrador", status: "DRAFT", teacherId: boss.id }),
      await app.course({ title: "Ajeno publicado" }),
      await app.course({ title: "Ajeno en borrador", status: "DRAFT" })
    ];
    const options = async (user: TestUser, query: string) => {
      const found = (await app.as(user).get(`/admin/courses/options?${query}`)).body as Array<{ id: string }>;
      return [mine, theirs, draft].map((course) => found.some((item) => item.id === course.id));
    };
    assert.deepEqual(await options(boss, "give=1"), [true, true, false]);
    assert.deepEqual(await options(boss, "give=1&published=1"), [false, true, false]);
    assert.deepEqual(await options(boss, ""), [true, false, false]);
    assert.deepEqual(await options(loner, "give=1"), [false, false, false]);
    assert.deepEqual(await options(reader, "give=1"), [false, false, false]);

    const open = async (user: TestUser, course: typeof theirs) => {
      const lesson = await app.as(user).get(`/lessons/${course.lessonIds[0]}`);
      return [(await app.as(user).get(`/courses/${course.id}`)).status, lesson.status, lesson.body.preview];
    };
    assert.deepEqual(await open(boss, theirs), [200, 200, true]);
    assert.deepEqual(await open(boss, draft), [404, 404, undefined]);
    assert.deepEqual(await open(loner, theirs), [404, 404, undefined]);
    assert.deepEqual(await open(reader, theirs), [404, 404, undefined]);
  });

  test("cada asignación dice quién la sigue pidiendo, que es lo mismo que la vuelve a poner", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const [guards, bosses, job, free, off] = [
      await app.course({ title: "Accesos" }),
      await app.course({ title: "Mando" }),
      await app.course({ title: "Radio" }),
      await app.course({ title: "Extra" }),
      await app.course({ title: "Retirado", status: "ARCHIVED" })
    ];
    const service = await app.service({ name: "Torre Norte" });
    await prisma.serviceCourse.createMany({
      data: [
        { serviceId: service.id, courseId: guards.id, positions: ["Guardia"] },
        { serviceId: service.id, courseId: bosses.id, positions: ["Jefe de turno"] },
        { serviceId: service.id, courseId: off.id }
      ]
    });
    const profile = await prisma.jobProfile.create({ data: { name: "Guardia", courses: { create: [{ courseId: job.id }] } } });
    const person = await app.user({ name: "Ana Paz", jobProfileId: profile.id });
    await prisma.serviceAssignment.create({ data: { userId: person.id, serviceId: service.id } });
    for (const course of [guards, bosses, job, free, off]) {
      await app.enroll(person.id, course.id);
    }
    const rows = async () => {
      const page: AssignmentsPage = (await app.as(admin).get(`/assignments?userId=${person.id}`)).body;
      return Object.fromEntries(page.items.map((row) => [row.course.title, row.requiredText]));
    };
    assert.deepEqual(await rows(), {
      Accesos: "Lo pide su servicio, Torre Norte.",
      Mando: null,
      Radio: "Lo pide su puesto, Guardia.",
      Extra: null,
      Retirado: null
    });

    const page: AssignmentsPage = (await app.as(admin).get(`/assignments?userId=${person.id}`)).body;
    await bulk(admin, "REMOVE", page.items.map((row) => row.id));
    assert.deepEqual(await rows(), {});
    await transaction((tx) => syncPeople(tx, { userIds: [person.id], actorId: null, now: new Date() }));
    assert.deepEqual(Object.keys(await rows()).sort(), ["Accesos", "Radio"]);
  });

  test("la lista combina filtros, cuenta por estado y encuentra por persona y por curso", async () => {
    const [admin, teacher] = [await app.user({ roles: ["ADMIN"] }), await app.user({ roles: ["TEACHER"], permissions: ["PEOPLE_VIEW"] })];
    const [night, fire] = [await app.course({ title: "Turno nocturno", teacherId: teacher.id }), await app.course({ title: "Evacuación" })];
    const service = await app.service({ managerIds: [teacher.id] });
    const [inside, outside, gone] = [
      await app.user({ name: "Nadia Núñez", employeeCode: "T-77" }),
      await app.user({ name: "Omar Vega" }),
      await app.user({ name: "Nadia Baja", status: "DISABLED" })
    ];
    await prisma.serviceAssignment.create({ data: { userId: inside.id, serviceId: service.id } });
    const done = { status: "COMPLETED", completedAt: new Date(), accreditedAt: new Date(), progressPercent: 100 } as const;
    await app.enroll(inside.id, night.id, { expiresAt: daysFromNow(3) });
    await app.enroll(inside.id, fire.id, { ...done, accreditedUntil: daysFromNow(5) });
    await app.enroll(outside.id, night.id, { expiresAt: daysFromNow(-1) });
    await app.enroll(outside.id, fire.id, { ...done, accreditedUntil: daysFromNow(200) });
    await app.enroll(gone.id, night.id);

    const list = async (user: TestUser, query: string): Promise<AssignmentsPage> => (await app.as(user).get(`/assignments?${query}`)).body;
    const shown = (page: AssignmentsPage) => page.items.map((row: AssignmentRow) => `${row.person.name}: ${row.course.title}`).sort();
    const counted = (page: AssignmentsPage) => Object.entries(page.counts).filter(([, count]) => count > 0);

    assert.deepEqual(shown(await list(admin, "search=nadia%20nunez")), ["Nadia Núñez: Evacuación", "Nadia Núñez: Turno nocturno"]);
    const byCourse = await list(admin, "search=nocturno&status=OVERDUE");
    assert.deepEqual(shown(byCourse), ["Omar Vega: Turno nocturno"]);
    // Las pestañas cuentan lo mismo sin el filtro de estado.
    assert.deepEqual([byCourse.total, counted(byCourse)], [1, [["NOT_STARTED", 1], ["OVERDUE", 1]]]);
    assert.deepEqual(shown(await list(admin, `due=WEEK&courseId=${night.id}`)), ["Nadia Núñez: Turno nocturno"]);
    assert.deepEqual(shown(await list(admin, `due=EXPIRING&courseId=${fire.id}`)), ["Nadia Núñez: Evacuación"]);
    assert.deepEqual(shown(await list(admin, `clientId=${service.clientId}&status=COMPLETED`)), ["Nadia Núñez: Evacuación"]);
    // Una cuenta dada de baja solo sale si se pregunta por ella.
    assert.deepEqual(shown(await list(admin, `userId=${gone.id}`)), ["Nadia Baja: Turno nocturno"]);

    // El instructor ve a la gente de su servicio en todo, y a los demás solo en sus cursos.
    assert.deepEqual(shown(await list(teacher, "")), ["Nadia Núñez: Evacuación", "Nadia Núñez: Turno nocturno", "Omar Vega: Turno nocturno"]);
    const second = await list(teacher, "page=2&pageSize=2");
    assert.deepEqual([second.items.length, second.total, second.page], [1, 3, 2]);
  });

  test("cambiar varias a la vez toca solo las que tocan, dice cuáles no y queda en la historia de cada quien", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const course = await app.course({ title: "Bitácora", defaultDueDays: 10 });
    const people = await Promise.all(["Ada", "Bea", "Cid", "Dan", "Eli"].map((name) => app.user({ name: `${name} Mora` })));
    const [open, late, valid, paused, pausedDone] = people as [TestUser, TestUser, TestUser, TestUser, TestUser];
    const done = { completedAt: daysFromNow(-10), accreditedAt: daysFromNow(-10), progressPercent: 100, scorePercent: 95 };
    const rows = [
      await app.enroll(open.id, course.id, { expiresAt: endOfLocalDay(daysFromNow(2)) }),
      await app.enroll(late.id, course.id, { status: "EXPIRED", expiresAt: daysFromNow(-5) }),
      await app.enroll(valid.id, course.id, { ...done, status: "COMPLETED" }),
      await app.enroll(paused.id, course.id, { status: "SUSPENDED", dueDays: 4 }),
      await app.enroll(pausedDone.id, course.id, { ...done, status: "SUSPENDED" })
    ];
    const ids = rows.map((row) => row.id);
    const states = async () => {
      const found = await prisma.enrollment.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
      return ids.map((id) => found.find((row) => row.id === id)?.status ?? "BORRADA");
    };

    assert.equal((await bulk(admin, "EXTEND", ids)).status, 400);
    assert.equal((await bulk(admin, "EXTEND", ids, { dueAt: daysFromNow(-1).toISOString() })).status, 400);
    const day = localDayKey(daysFromNow(20));
    const extended = await bulk(admin, "EXTEND", ids, { dueAt: day });
    assert.deepEqual([extended.body.updated, extended.body.skipped], [2, 3]);
    assert.match(extended.body.message, /^2 asignaciones tienen nueva fecha límite: .+\. 3 se quedaron igual\. Lo acreditado/);
    assert.equal((await enrollmentOf(late.id, course.id))?.expiresAt?.toISOString(), endOfLocalDay(daysFromNow(20)).toISOString());
    assert.deepEqual(await states(), ["ACTIVE", "ACTIVE", "COMPLETED", "SUSPENDED", "SUSPENDED"]);
    const event = await lastEvent();
    assert.match(event.summary, /^Cambió la fecha límite de 2 personas en Bitácora: ahora /);
    assert.deepEqual(new Set((event.metadata as { userIds: string[] }).userIds), new Set([open.id, late.id]));

    const pause = await bulk(admin, "PAUSE", ids, { reason: "Obra detenida" });
    assert.deepEqual([pause.body.updated, pause.body.skipped], [2, 3]);
    assert.equal((await lastEvent()).summary, "Puso en pausa a 2 personas en Bitácora. Motivo: Obra detenida");

    // Al retomar, quien ya acreditó recupera lo suyo y los demás conservan su plazo.
    const resumed = await bulk(admin, "RESUME", ids);
    assert.deepEqual([resumed.body.updated, resumed.body.skipped], [4, 1]);
    assert.deepEqual(await states(), ["ACTIVE", "ACTIVE", "COMPLETED", "ACTIVE", "COMPLETED"]);
    const back = (await enrollmentOf(pausedDone.id, course.id))!;
    assert.deepEqual([Number(back.progressPercent), Number(back.scorePercent), back.cycle], [100, 95, 1]);
    assert.equal((await enrollmentOf(open.id, course.id))?.expiresAt?.toISOString(), endOfLocalDay(daysFromNow(20)).toISOString());
    assert.equal((await enrollmentOf(paused.id, course.id))?.expiresAt?.toISOString(), endOfLocalDay(new Date(), 4).toISOString());

    // Renovar dos veces a la vez abre una sola vuelta.
    const renewed = await Promise.all([1, 2].map(() => bulk(admin, "RENEW", ids, { dueAt: null })));
    assert.deepEqual(renewed.map((item) => item.body.updated).sort(), [0, 2]);
    const again = (await enrollmentOf(valid.id, course.id))!;
    assert.deepEqual([again.cycle, again.status, again.expiresAt, again.dueDays], [2, "ACTIVE", null, null]);
    assert.equal(await prisma.notification.count({ where: { userId: valid.id, kind: "ENROLLMENT" } }), 1);

    // Quitar borra lo que nadie ha tocado y pone en pausa lo que ya tiene historia.
    await prisma.lessonProgress.create({ data: { userId: open.id, lessonId: course.lessonIds[0]!, lastSeenAt: new Date() } });
    const removed = await bulk(admin, "REMOVE", ids);
    assert.deepEqual([removed.body.updated, removed.body.skipped], [5, 0]);
    assert.equal(removed.body.message, "2 asignaciones se quitaron. 3 ya tenían avance y quedaron en pausa.");
    assert.deepEqual(await states(), ["SUSPENDED", "BORRADA", "SUSPENDED", "BORRADA", "SUSPENDED"]);
    assert.equal((await lastEvent()).action, "ENROLLMENT_REVOKED");
    assert.equal((await bulk(admin, "REMOVE", ids)).body.message, "No cambió nada. Lo que ya tiene avance o constancia se conserva.");
  });

  test("lo propio lo cambia otra persona, salvo en administración", async () => {
    const teacher = await app.user({ roles: ["TEACHER", "STUDENT"] });
    const boss = await app.user({ roles: ["ADMIN", "STUDENT"] });
    const guard = await app.user({ name: "Ana Paz" });
    const course = await app.course({ title: "Rondines", teacherId: teacher.id, requiresSession: true, defaultDueDays: 10 });
    const [own, hers, chief] = [await app.enroll(teacher.id, course.id), await app.enroll(guard.id, course.id), await app.enroll(boss.id, course.id)];
    const trainedAt = localDayKey(daysFromNow(-1));

    const trained = await bulk(teacher, "MARK_TRAINED", [own.id, hers.id], { trainedAt });
    assert.deepEqual([trained.body.updated, trained.body.skipped], [1, 1]);
    assert.match(trained.body.message, /\. Lo tuyo lo cambia otra persona del equipo\.$/);
    assert.equal((await enrollmentOf(teacher.id, course.id))?.trainedAt, null);
    assert.notEqual((await enrollmentOf(guard.id, course.id))?.trainedAt, null);
    for (const action of ["EXTEND", "PAUSE", "REMOVE", "RENEW"] as const) {
      const { body } = await bulk(teacher, action, [own.id], { dueAt: localDayKey(daysFromNow(9)) });
      assert.equal(body.message, "No cambió nada. Lo tuyo lo cambia otra persona del equipo.", action);
    }
    const given = await app.as(teacher).post("/assignments", { courseIds: [course.id], userIds: [teacher.id], trainedAt });
    assert.deepEqual([given.status, given.body.error], [403, "Tu propia capacitación la registra otra persona del equipo."]);
    assert.equal((await bulk(boss, "EXTEND", [chief.id], { dueAt: localDayKey(daysFromNow(9)) })).body.updated, 1);
  });

  test("las consignas de un servicio solo las ve y las da quien lo lleva", async () => {
    const [keeper, other] = [await app.user({ roles: ["TEACHER"] }), await app.user({ roles: ["TEACHER"] })];
    const orders = await app.course({ title: "Consignas de la torre", kind: "SITE_ORDERS" });
    const common = await app.course({ title: "Radio" });
    const tower = await app.service({ managerIds: [keeper.id], courseIds: [orders.id] });
    const plant = await app.service({ managerIds: [other.id] });
    const [inTower, inPlant] = [await app.user(), await app.user()];
    await prisma.serviceAssignment.createMany({
      data: [{ userId: inTower.id, serviceId: tower.id }, { userId: inPlant.id, serviceId: plant.id }]
    });

    const tries = async (user: TestUser, course: typeof orders, service: { id: string }, person: TestUser) => {
      const api = app.as(user);
      const options = (await api.get("/admin/courses/options?give=1")).body as Array<{ id: string }>;
      const responses = [
        await api.get(`/courses/${course.id}`),
        await api.get(`/lessons/${course.lessonIds[0]}`),
        await api.post("/assignments", { courseIds: [course.id], userIds: [person.id] }),
        await api.put(`/services/${service.id}/courses`, { courses: [{ courseId: course.id }] }),
        await api.post("/sessions", { title: course.title, courseId: course.id, startsAt: daysFromNow(1).toISOString(), userIds: [person.id] })
      ];
      return [options.some((item) => item.id === course.id), ...responses.map((response) => response.status)];
    };
    assert.deepEqual(await tries(other, orders, plant, inPlant), [false, 404, 404, 403, 400, 403]);
    assert.equal(await enrollmentOf(inPlant.id, orders.id), null);
    assert.deepEqual(await tries(other, common, plant, inPlant), [true, 200, 200, 200, 200, 201]);
    assert.deepEqual(await tries(keeper, orders, tower, inTower), [true, 200, 200, 200, 200, 201]);
  });

  test("recordar llega una vez al día, y registrar la capacitación abre el plazo o acredita", async () => {
    const [admin, trainer] = [
      await app.user({ roles: ["ADMIN"] }),
      await app.user({ roles: ["TEACHER"], permissions: ["TRAINING_RELEASE"] })
    ];
    const [one, two] = [
      await app.course({ title: "Alfa", requiresSession: true, teacherId: trainer.id }),
      await app.course({ title: "Beta", teacherId: trainer.id })
    ];
    const foreign = await app.course({ title: "Gama" });
    const [person, ready] = [await app.user({ name: "Fer Lara" }), await app.user({ name: "Gil Lara" })];
    const rows = [
      await app.enroll(person.id, one.id, { dueDays: 6 }),
      await app.enroll(person.id, two.id),
      await app.enroll(ready.id, one.id, { dueDays: 6 }),
      await app.enroll(ready.id, foreign.id, { reinforcementPending: true })
    ];
    const ids = rows.map((row) => row.id);
    await prisma.lessonProgress.createMany({
      data: one.lessonIds.map((lessonId) => ({ userId: ready.id, lessonId, completedAt: new Date() }))
    });

    const reminders = await Promise.all([1, 2].map(() => bulk(admin, "REMIND", ids)));
    assert.deepEqual(reminders.map((item) => item.body.updated).sort(), [0, 3]);
    const notice = await prisma.notification.findMany({ where: { userId: person.id } });
    assert.deepEqual(notice.map((item) => [item.title, item.body]), [["Te faltan 2 cursos por terminar", "Alfa y Beta."]]);
    assert.equal(await noticesOf(ready.id), 1);

    // Cada permiso abre lo suyo, y lo que no le toca a quien pide cuenta como que no cambió.
    assert.equal((await bulk(trainer, "PAUSE", ids)).status, 403);
    assert.equal((await bulk(await app.user({ roles: ["TEACHER"], permissions: ["ASSIGNMENTS_MANAGE"] }), "MARK_TRAINED", ids)).status, 403);
    const trained = await bulk(trainer, "MARK_TRAINED", ids, { trainedAt: localDayKey(new Date()) });
    assert.deepEqual([trained.body.updated, trained.body.skipped], [3, 1]);
    assert.equal((await enrollmentOf(person.id, one.id))?.expiresAt?.toISOString(), endOfLocalDay(new Date(), 6).toISOString());
    // Ya había visto todas las clases: solo le faltaba eso.
    const finished = (await enrollmentOf(ready.id, one.id))!;
    assert.deepEqual([finished.status, finished.trainedById], ["COMPLETED", trainer.id]);
    assert.equal(await prisma.certificate.count({ where: { userId: ready.id, courseId: one.id } }), 1);
    assert.deepEqual((await bulk(trainer, "MARK_TRAINED", ids)).body.updated, 0);
  });

  test("3 cursos a 500 personas salen de una vez, y repetirlo no duplica", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const courses = [await app.course(), await app.course(), await app.course()];
    const service = await app.service();
    const ids = Array.from({ length: 500 }, (_, index) => `masiva-${index}`);
    await prisma.user.createMany({ data: ids.map((id) => ({ id, displayName: `Masiva ${id}`, email: `${id}@pruebas.local` })) });
    await prisma.userRole.createMany({ data: ids.map((userId) => ({ userId, role: "STUDENT" as const })) });
    await prisma.serviceAssignment.createMany({ data: ids.map((userId) => ({ userId, serviceId: service.id })) });
    const body = { courseIds: courses.map((course) => course.id), serviceIds: [service.id] };

    const response = await app.as(admin).post("/assignments", body);
    assert.deepEqual([response.status, response.body.created], [200, 1500]);
    assert.equal(response.body.message, "1500 asignaciones nuevas, de 3 cursos para 500 personas.");
    const again = await app.as(admin).post("/assignments", body);
    assert.deepEqual([again.body.already, again.body.message], [1500, "500 personas ya tenían los 3 cursos."]);
    assert.equal(await prisma.notification.count({ where: { userId: { in: ids } } }), 500);

    const rows = await prisma.enrollment.findMany({ where: { userId: { in: ids } }, take: 1000, select: { id: true } });
    const paused = await bulk(admin, "PAUSE", rows.map((row) => row.id));
    assert.deepEqual([paused.status, paused.body.updated], [200, 1000]);
    assert.equal((await bulk(admin, "PAUSE", [...rows.map((row) => row.id), "uno-de-mas"])).status, 400);
  });

  test("la lista empieza por quien necesita que se haga algo, y cada página sigue donde se quedó la anterior", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const course = await app.course({ requiresSession: true });
    const trained = { trainedAt: daysFromNow(-5) };
    const done = { status: "COMPLETED", progressPercent: 100 } as const;
    const inOrder = {
      "Lleva 20 días tarde": { ...trained, status: "EXPIRED", expiresAt: daysFromNow(-20) },
      "Se le venció ayer": { ...trained, expiresAt: daysFromNow(-1) },
      Reprobó: { ...trained, reinforcementPending: true, expiresAt: daysFromNow(4) },
      "Le caducó": { ...done, completedAt: daysFromNow(-90), accreditedUntil: daysFromNow(-3) },
      "Espera en sitio": {},
      "Le quedan 2 días": { ...trained, expiresAt: daysFromNow(2) },
      "Sin fecha": trained,
      "A la mitad": { ...trained, progressPercent: 40, expiresAt: daysFromNow(1) },
      "Acreditó ayer": { ...done, completedAt: daysFromNow(-1) },
      "Acreditó antes": { ...done, completedAt: daysFromNow(-30) },
      "En pausa": { status: "SUSPENDED" }
    } as const;
    // Se dan de alta al revés: el orden no puede salir de cuándo se asignó.
    for (const [name, facts] of Object.entries(inOrder).reverse()) {
      await app.enroll((await app.user({ name })).id, course.id, facts);
    }
    const names: string[] = [];
    for (const page of [1, 2, 3, 4, 5]) {
      const { items, total }: AssignmentsPage = (await app.as(admin).get(`/assignments?courseId=${course.id}&pageSize=3&page=${page}`)).body;
      assert.equal(total, 11);
      names.push(...items.map((row) => row.person.name));
    }
    assert.deepEqual(names, Object.keys(inOrder));
  });

  test("cada estado de la lista coincide con su contador", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const all: AssignmentsPage = (await app.as(admin).get("/assignments?pageSize=1")).body;
    assert.equal(all.total, Object.values(all.counts).reduce((sum, count) => sum + count, 0));
    for (const status of Object.keys(all.counts) as TrainingStatus[]) {
      const page: AssignmentsPage = (await app.as(admin).get(`/assignments?pageSize=200&status=${status}`)).body;
      assert.equal(page.total, all.counts[status]);
      assert.ok(page.items.every((row) => row.status === status));
    }
  });
}
