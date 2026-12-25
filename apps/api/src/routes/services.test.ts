import assert from "node:assert/strict";
import { test } from "node:test";
import type { CoveragePerson, ServiceDetail, ServicePerson } from "../contract.js";
import { startApp } from "../test/harness.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const enrollment = (userId: string, courseId: string) =>
    prisma.enrollment.findUnique({ where: { userId_courseId: { userId, courseId } } });
  const statusOf = async (userId: string, courseId: string) => (await enrollment(userId, courseId))?.status;
  const openIn = (serviceId: string) => prisma.serviceAssignment.count({ where: { serviceId, endedAt: null } });
  const lastSummary = async (targetId: string) =>
    (await prisma.auditEvent.findFirstOrThrow({ where: { targetId }, orderBy: { createdAt: "desc" } })).summary;
  const accredited = () => ({
    status: "COMPLETED" as const,
    progressPercent: 100,
    completedAt: new Date(),
    accreditedAt: new Date()
  });

  test("un servicio se arma con responsables, cursos y gente, y dice qué le falta a cada quien", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const [first, second] = [await app.user({ roles: ["TEACHER"], name: "Zoe" }), await app.user({ roles: ["TEACHER"], name: "Abel" })];
    const [guard, chief] = [await app.user({ name: "Bruno Paz", employeeCode: "G-1" }), await app.user({ name: "Ana Paz" })];
    const [basic, orders, draft] = [
      await app.course({ title: "Rondines", defaultDueDays: 10 }),
      await app.course({ title: "Consignas", kind: "SITE_ORDERS" }),
      await app.course({ title: "Radio", status: "DRAFT" })
    ];
    const client = await prisma.client.create({ data: { name: "Puerto Seco" } });

    const created = await app.as(admin).post("/services", { name: "Acceso Principal", clientId: client.id, city: "León" });
    assert.equal(created.status, 201);
    const { id } = created.body;
    assert.deepEqual([created.body.siteOrders, created.body.client.name, created.body.managers], ["MISSING", "Puerto Seco", []]);
    assert.equal((await app.as(admin).post("/services", { name: "acceso principal", clientId: client.id })).status, 409);
    // En otro cliente sí se puede llamar igual.
    assert.equal((await app.as(admin).post("/services", { name: "Acceso principal" })).status, 201);

    // El orden de los responsables se respeta: el primero recibe los refuerzos.
    const managed = await app.as(admin).put(`/services/${id}/managers`, { userIds: [first.id, second.id] });
    assert.deepEqual(managed.body.managers.map((item: { name: string }) => item.name), ["Zoe", "Abel"]);
    assert.equal((await app.as(admin).put(`/services/${id}/managers`, { userIds: [guard.id] })).status, 400);
    const gone = await app.user({ roles: ["TEACHER"], status: "DISABLED" });
    assert.equal((await app.as(admin).put(`/services/${id}/managers`, { userIds: [first.id, gone.id] })).status, 400);

    const people = await app.as(admin).post(`/services/${id}/people`, { userIds: [guard.id, chief.id, guard.id], position: "Guardia" });
    assert.deepEqual([people.status, people.body.assigned], [200, 0]);
    await app.as(admin).put(`/services/${id}/people/${chief.id}`, { position: "Jefe de turno" });
    assert.match(await lastSummary(id), /^Cambió el puesto de Ana Paz en Acceso Principal: antes Guardia, ahora Jefe de turno\.$/);

    const saved = await app.as(admin).put(`/services/${id}/courses`, {
      courses: [
        { courseId: orders.id, dueDays: 3 },
        { courseId: basic.id, positions: ["guardia ", "Guardia"] },
        { courseId: draft.id }
      ]
    });
    // Consignas a los dos, Rondines solo al guardia, y el borrador a nadie hasta que se publique.
    assert.equal(saved.body.assigned, 3);
    const service: ServiceDetail = saved.body.service;
    assert.equal(service.siteOrders, "PUBLISHED");
    assert.deepEqual(
      service.courses.map((item) => [item.course.title, item.course.status, item.dueDays, item.positions, item.compliance.assigned]),
      [
        ["Consignas", "PUBLISHED", 3, [], 2],
        ["Rondines", "PUBLISHED", null, ["Guardia"], 1],
        ["Radio", "DRAFT", null, [], 0]
      ]
    );
    const [ana, bruno] = service.peopleList as [ServicePerson, ServicePerson];
    assert.deepEqual([ana.name, ana.position, ana.required, ana.missing.length], ["Ana Paz", "Jefe de turno", 1, 1]);
    assert.deepEqual([bruno.employeeCode, bruno.required, bruno.accredited, bruno.ready], ["G-1", 2, 0, false]);
    assert.deepEqual(bruno.missing.map((item) => [item.course.title, item.status]), [["Consignas", "NOT_STARTED"], ["Rondines", "NOT_STARTED"]]);
    assert.ok(bruno.missing.every((item) => item.dueAt));
    assert.equal(service.canManage, true);

    // Un curso que se quita deja de pedirse. Lo acreditado se queda.
    await prisma.enrollment.update({ where: { userId_courseId: { userId: guard.id, courseId: orders.id } }, data: accredited() });
    await app.as(admin).put(`/services/${id}/courses`, { courses: [{ courseId: draft.id }] });
    assert.deepEqual(
      [await statusOf(guard.id, orders.id), await statusOf(guard.id, basic.id), await statusOf(chief.id, orders.id)],
      ["COMPLETED", "SUSPENDED", "SUSPENDED"]
    );

    const twice = await app.as(admin).put(`/services/${id}/courses`, { courses: [{ courseId: basic.id }, { courseId: basic.id }] });
    assert.equal(twice.status, 400);
    const old = await app.course({ status: "ARCHIVED" });
    assert.equal((await app.as(admin).put(`/services/${id}/courses`, { courses: [{ courseId: old.id }] })).status, 400);

    const edited = await app.as(admin).put(`/services/${id}`, { name: "Acceso Norte", clientId: null });
    assert.deepEqual([edited.body.name, edited.body.client, edited.body.city], ["Acceso Norte", null, "León"]);
    assert.equal(await lastSummary(id), "Corrigió el servicio Acceso Principal. Nombre: antes Acceso Principal, ahora Acceso Norte. Cliente: antes Puerto Seco, ahora vacío.");
  });

  test("entrar, moverse y salir de un servicio pone al día los cursos sin duplicar a nadie", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const guard = await app.user({ name: "Ciro Luna", serviceLabel: "Texto viejo" });
    const [here, there] = [await app.course(), await app.course()];
    const from = await app.service({ name: "Caseta", courseIds: [here.id] });
    const to = await app.service({ name: "Andén", courseIds: [there.id] });

    // Dos toques a la vez: una sola alta y un solo aviso.
    const both = await Promise.all([1, 2].map(() => app.as(admin).post(`/services/${from.id}/people`, { userIds: [guard.id], position: "Guardia" })));
    assert.deepEqual(both.map((item) => item.status), [200, 200]);
    assert.deepEqual(both.map((item) => item.body.assigned).sort(), [0, 1]);
    assert.equal(await openIn(from.id), 1);
    assert.equal(await prisma.notification.count({ where: { userId: guard.id } }), 1);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: guard.id } })).serviceLabel, null);

    // Agregarlo otra vez no le cambia el puesto ni la fecha en que entró.
    const again = await app.as(admin).post(`/services/${from.id}/people`, { userIds: [guard.id], position: "Otro" });
    assert.equal(again.body.service.peopleList[0].position, "Guardia");

    // Sin mover queda en los dos, como comodín.
    await app.as(admin).post(`/services/${to.id}/people`, { userIds: [guard.id] });
    assert.deepEqual([await openIn(from.id), await openIn(to.id)], [1, 1]);
    // Mover lo deja solo en el nuevo y le pausa lo que pedía el otro.
    await app.as(admin).post(`/services/${to.id}/people`, { userIds: [guard.id], move: true });
    assert.deepEqual([await openIn(from.id), await openIn(to.id)], [0, 1]);
    assert.deepEqual([await statusOf(guard.id, here.id), await statusOf(guard.id, there.id)], ["SUSPENDED", "ACTIVE"]);
    assert.equal(await lastSummary(to.id), "Sacó de Caseta a quienes se quedan solo en Andén.");

    const left = await app.as(admin).delete(`/services/${to.id}/people/${guard.id}`);
    assert.deepEqual([left.status, left.body.people], [200, 0]);
    assert.equal(await statusOf(guard.id, there.id), "SUSPENDED");
    // Queda en su historia y repetirlo no truena.
    assert.equal(await prisma.serviceAssignment.count({ where: { userId: guard.id, endedAt: { not: null } } }), 2);
    assert.equal((await app.as(admin).delete(`/services/${to.id}/people/${guard.id}`)).status, 200);
    assert.equal((await app.as(admin).put(`/services/${to.id}/people/${guard.id}`, { position: "Guardia" })).status, 404);

    // Al regresar retoma lo que tenía.
    const back = await app.as(admin).post(`/services/${to.id}/people`, { userIds: [guard.id] });
    assert.equal(back.body.assigned, 1);
    assert.equal(await statusOf(guard.id, there.id), "ACTIVE");

    const gone = await app.user({ name: "Dora Baja", status: "DISABLED" });
    const rejected = await app.as(admin).post(`/services/${to.id}/people`, { userIds: [guard.id, gone.id] });
    assert.equal(rejected.status, 400);
    assert.match(rejected.body.fields.userIds, /^Dora Baja ya no es un colaborador activo/);
  });

  test("archivar un servicio conserva a su gente y deja de pedir sus cursos, y activarlo lo devuelve todo", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const [guard, newcomer] = [await app.user(), await app.user()];
    const course = await app.course();
    const service = await app.service({ name: "Lobby", courseIds: [course.id] });
    await app.as(admin).post(`/services/${service.id}/people`, { userIds: [guard.id] });

    await app.as(admin).put(`/services/${service.id}/status`, { status: "ARCHIVED" });
    assert.equal(await openIn(service.id), 1);
    assert.equal(await statusOf(guard.id, course.id), "SUSPENDED");
    const closed = await app.as(admin).post(`/services/${service.id}/people`, { userIds: [newcomer.id] });
    assert.deepEqual([closed.status, closed.body.code], [409, "SERVICE_ARCHIVED"]);

    await app.as(admin).put(`/services/${service.id}/status`, { status: "ACTIVE" });
    assert.equal(await statusOf(guard.id, course.id), "ACTIVE");
    const history = await prisma.auditEvent.findMany({ where: { targetId: service.id, action: "SERVICE_CHANGED" }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(
      history.map((item) => item.summary),
      ["Archivó el servicio Lobby. Sus cursos dejaron de pedirse a 1 persona.", "Activó otra vez el servicio Lobby, con 1 persona."]
    );
  });

  test("un instructor lleva solo sus servicios, sus cursos y su gente", async () => {
    const teacher = await app.user({ roles: ["TEACHER"], permissions: ["ASSIGNMENTS_MANAGE"] });
    const watcher = await app.user({ roles: ["TEACHER"], permissions: [] });
    const [own, foreign] = [await app.course({ title: "Mío", teacherId: teacher.id }), await app.course({ title: "Ajeno" })];
    const mine = await app.service({ name: "Jardín", managerIds: [teacher.id, watcher.id], courseIds: [foreign.id] });
    const other = await app.service({ name: "Sótano" });
    const [free, busy] = [await app.user({ name: "Eva Sol" }), await app.user({ name: "Fabián Río", phone: "5500000001" })];
    await prisma.serviceAssignment.create({ data: { userId: busy.id, serviceId: other.id } });

    const list = await app.as(teacher).get("/services?search=jardin");
    assert.deepEqual(list.body.map((item: { name: string }) => item.name), ["Jardín"]);
    assert.equal((await app.as(teacher).get("/services")).body.length, 1);
    for (const path of ["", "/coverage"]) {
      assert.equal((await app.as(teacher).get(`/services/${other.id}${path}`)).status, 404);
    }
    assert.equal((await app.as(teacher).post(`/services/${other.id}/people`, { userIds: [free.id] })).status, 404);
    assert.equal((await app.as(teacher).put(`/services/${other.id}/courses`, { courses: [] })).status, 404);

    // Responde por su servicio, así que decide qué cursos pide aunque los imparta otra persona.
    const courses = [{ courseId: foreign.id, dueDays: 9 }, { courseId: own.id, dueDays: 5 }];
    const kept = await app.as(teacher).put(`/services/${mine.id}/courses`, { courses });
    assert.deepEqual(kept.body.service.courses.map((item: { dueDays: number }) => item.dueDays), [9, 5]);
    assert.equal((await app.as(watcher).put(`/services/${mine.id}/courses`, { courses: [] })).status, 403);

    // Pide apoyo a gente que no es suya, sin sacarla de donde está.
    const moved = await app.as(teacher).post(`/services/${mine.id}/people`, { userIds: [busy.id], move: true });
    assert.equal(moved.status, 403);
    assert.match(moved.body.error, /^Fabián Río trabaja en otro servicio que no llevas/);
    assert.equal((await app.as(teacher).post(`/services/${mine.id}/people`, { userIds: [busy.id, free.id] })).body.assigned, 4);
    assert.equal(await openIn(other.id), 1);

    // Con el servicio a su cargo pero sin permiso, lo ve y no lo cambia.
    const seen = await app.as(watcher).get(`/services/${mine.id}`);
    assert.deepEqual([seen.status, seen.body.canManage, seen.body.people], [200, false, 2]);
    assert.equal((await app.as(watcher).post(`/services/${mine.id}/people`, { userIds: [free.id] })).status, 403);
    assert.equal((await app.as(teacher).put(`/services/${mine.id}/managers`, { userIds: [] })).status, 403);
  });

  test("la cobertura pone primero a quien ya tiene más de lo que pide el servicio", async () => {
    const teacher = await app.user({ roles: ["TEACHER"], permissions: [] });
    const [a, b, chiefs, draft] = [await app.course(), await app.course(), await app.course(), await app.course({ status: "DRAFT" })];
    const service = await app.service({ managerIds: [teacher.id], courseIds: [a.id, b.id, draft.id] });
    await prisma.serviceCourse.create({ data: { serviceId: service.id, courseId: chiefs.id, positions: ["Jefe"] } });
    const [half, full, nothing, inside, off] = [
      await app.user({ name: "Cobertura Media" }),
      await app.user({ name: "Cobertura Total", employeeCode: "C-9", phone: "5500000002" }),
      await app.user({ name: "Cobertura Nula" }),
      await app.user({ name: "Cobertura Dentro" }),
      await app.user({ name: "Cobertura Baja", status: "DISABLED" })
    ];
    const now = await app.service({ name: "Donde está" });
    await prisma.serviceAssignment.createMany({
      data: [{ userId: inside.id, serviceId: service.id }, { userId: full.id, serviceId: now.id }]
    });
    for (const [person, course] of [[half, a], [full, a], [full, b], [inside, a], [off, a]] as const) {
      await app.enroll(person.id, course.id, accredited());
    }
    // Lo que ya venció no cuenta.
    await app.enroll(half.id, b.id, { ...accredited(), accreditedUntil: new Date(Date.now() - 86_400_000) });

    const list: CoveragePerson[] = (await app.as(teacher).get(`/services/${service.id}/coverage?search=cobertura`)).body;
    assert.deepEqual(
      list.map((item) => [item.name, item.accredited, item.required, item.missing.map((course) => course.id)]),
      [
        ["Cobertura Total", 2, 2, []],
        ["Cobertura Media", 1, 2, [b.id]],
        ["Cobertura Nula", 0, 2, [a.id, b.id]]
      ]
    );
    // Solo lo necesario para pedir apoyo.
    assert.deepEqual(list[0], {
      id: full.id,
      name: "Cobertura Total",
      jobTitle: null,
      photoUrl: null,
      employeeCode: "C-9",
      phone: "5500000002",
      serviceName: "Donde está",
      accredited: 2,
      required: 2,
      missing: []
    });
    assert.ok((await app.as(teacher).get(`/services/${service.id}/coverage`)).body.length <= 50);
  });

  test("los servicios escritos a mano se juntan, se sugieren y se convierten en servicios de verdad", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const course = await app.course();
    const existing = await app.service({ name: "Clínica Álamo", courseIds: [course.id] });
    const people = await Promise.all(
      ["Clinica alamo", "CLÍNICA  ÁLAMO", "Clinica alamo", "Fábrica Sur", "fabrica sur "].map((serviceLabel) => app.user({ serviceLabel }))
    );
    const placed = await app.user({ serviceLabel: "Fábrica Sur" });
    await prisma.serviceAssignment.create({ data: { userId: placed.id, serviceId: existing.id } });
    await app.user({ serviceLabel: "Fábrica Sur", status: "DISABLED" });
    await app.user({ serviceLabel: "   " });

    const labels = (await app.as(admin).get("/services/labels")).body;
    assert.deepEqual(
      labels.map((item: { label: string; people: number; suggestion: { id: string } | null }) => [item.label, item.people, item.suggestion?.id ?? null]),
      [["Clinica alamo", 3, existing.id], ["Fábrica Sur", 2, null]]
    );

    const body = { labels: [{ label: "Clinica alamo", serviceId: existing.id }, { label: "Fábrica Sur" }, { label: "No existe" }] };
    const linked = await Promise.all([1, 2].map(() => app.as(admin).post("/services/from-labels", body)));
    assert.deepEqual(linked.map((item) => item.status), [200, 200]);
    assert.equal(linked.reduce((sum, item) => sum + item.body.people, 0), 5);
    const created = await prisma.service.findMany({ where: { name: "Fábrica Sur" } });
    assert.equal(created.length, 1);
    assert.deepEqual([await openIn(existing.id), await openIn(created[0]!.id)], [4, 2]);
    assert.equal(await statusOf(people[0]!.id, course.id), "ACTIVE");
    assert.deepEqual((await app.as(admin).get("/services/labels")).body, []);
    assert.deepEqual((await app.as(admin).post("/services/from-labels", body)).body, { services: 0, people: 0 });
  });

  test("500 personas entran a un servicio con 3 cursos, y archivarlo las pausa a todas", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const courses = [await app.course(), await app.course(), await app.course()];
    const service = await app.service({ name: "Magno", courseIds: courses.map((course) => course.id) });
    const ids = Array.from({ length: 500 }, (_, index) => `magno-${index}`);
    await prisma.user.createMany({ data: ids.map((id) => ({ id, displayName: `Magno ${id}`, email: `${id}@pruebas.local` })) });
    await prisma.userRole.createMany({ data: ids.map((userId) => ({ userId, role: "STUDENT" as const })) });

    const added = await app.as(admin).post(`/services/${service.id}/people`, { userIds: ids });
    assert.deepEqual([added.status, added.body.assigned, added.body.service.people], [200, 1500, 500]);
    assert.equal((await app.as(admin).put(`/services/${service.id}/status`, { status: "ARCHIVED" })).status, 200);
    assert.equal(await prisma.enrollment.count({ where: { userId: { in: ids }, status: "SUSPENDED" } }), 1500);
  });
}
