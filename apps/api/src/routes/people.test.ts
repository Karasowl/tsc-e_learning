import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { hashApplicationPassword } from "@tsc-capacita/wp-compat";
import type { PersonFile } from "../contract.js";
import { signSession } from "../lib/auth.js";
import { startApp, type TestUser } from "../test/harness.js";
import { jpg } from "../test/images.js";

const PASSWORD = "pato-mesa-4827";
const JPG = jpg(800, 800);
const PDF = { name: "diploma.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.7 de prueba") };

const app = await startApp();
if (app) {
  const { prisma } = app;
  const root = await app.user({ name: "Raíz Prueba", roles: ["SUPERADMIN"] });
  const admin = await app.user({ name: "Ada Administra", roles: ["ADMIN"] });
  const passwordHash = await hashApplicationPassword(PASSWORD);
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000);
  const names = (items: Array<{ name: string }>) => items.map((item) => item.name);
  const history = (targetId: string) =>
    prisma.auditEvent.findMany({ where: { targetId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { action: true, summary: true, actorId: true } });
  const person = (id: string) => prisma.user.findUniqueOrThrow({ where: { id }, include: { roles: true, serviceAssignments: { orderBy: { startedAt: "asc" } } } });
  const login = (identifier: string, password: string) => app.as(null).post("/auth/login", { identifier, password });

  test("un alta queda con su servicio, su puesto, sus cursos y un enlace que sí sirve", async () => {
    const [forAll, forGuards, forBosses] = [await app.course({ title: "Inducción", audience: "EVERYONE" }), await app.course(), await app.course()];
    const service = await app.service({ name: "Torre Alta", clientName: "Banco Ficticio" });
    await prisma.serviceCourse.createMany({
      data: [
        { serviceId: service.id, courseId: forGuards.id, positions: ["guardia"] },
        { serviceId: service.id, courseId: forBosses.id, positions: ["Jefe de turno"] }
      ]
    });
    const profile = await prisma.jobProfile.create({ data: { name: "Guardia de alta", level: 1 } });
    const input = {
      name: "  Beto   Pérez Luna ",
      phone: "+52 1 55 1000 0001",
      employeeCode: "TSC-1001",
      email: "",
      jobProfileId: profile.id,
      hiredAt: "2026-01-31",
      serviceId: service.id,
      position: "Guardia"
    };
    const created = await app.as(admin).post("/people", input);
    assert.equal(created.status, 201);
    const { access, assigned } = created.body;
    const row = created.body.person;
    assert.deepEqual(
      [row.name, row.phone, row.email, row.status, row.roles, row.jobTitle, row.service.name, row.service.position, row.training.assigned, assigned],
      ["Beto Pérez Luna", "5510000001", null, "INVITED", ["STUDENT"], "Guardia de alta", "Torre Alta", "Guardia", 2, 2]
    );
    const courses = await prisma.enrollment.findMany({ where: { userId: row.id }, select: { courseId: true } });
    assert.deepEqual(new Set(courses.map((item) => item.courseId)), new Set([forAll.id, forGuards.id]));
    assert.equal(access.emailSent, false);
    assert.match(access.message, /^Hola, Beto\. .*número de empleado: TSC-1001\.\nhttp.*\/activar\/[\w-]+\n/);
    assert.ok(access.whatsappUrl.startsWith("https://wa.me/525510000001?text=Hola"));

    // El doble toque no crea dos, y dice de quién es cada dato.
    const again = await app.as(admin).post("/people", input);
    assert.deepEqual([again.status, again.body.code], [409, "DUPLICATE"]);
    assert.deepEqual(again.body.fields, {
      employeeCode: "Ese número de empleado ya es de Beto Pérez Luna.",
      phone: "Ese celular ya es de Beto Pérez Luna."
    });

    // Un enlace nuevo deja sin valor al anterior.
    const first = access.url.split("/activar/")[1];
    const resent = (await app.as(admin).post(`/people/${row.id}/access-link`)).body;
    assert.equal((await app.as(null).get(`/auth/invitation/${first}`)).body.code, "EXPIRED");
    const session = await app.as(null).post(`/auth/invitation/${resent.url.split("/activar/")[1]}/activate`, { password: PASSWORD });
    assert.equal(session.status, 200);
    assert.equal(session.body.user.service.position, "Guardia");
    const recovery = (await app.as(admin).post(`/people/${row.id}/access-link`)).body;
    assert.match(recovery.url, /\/recuperar\//);
    assert.ok(Math.abs(Date.parse(recovery.expiresAt) - day(1).getTime()) < 60_000);

    const log = await history(row.id);
    assert.deepEqual(log.map((item) => item.action), ["USER_CREATED", "USER_ACCESS_SENT", "USER_INVITE_ACTIVATED", "USER_ACCESS_SENT"]);
    assert.equal(log[0]!.summary, "Dio de alta a Beto Pérez Luna en Torre Alta (Banco Ficticio).");
  });

  test("un alta mal llenada dice qué corregir y no deja nada a medias", async () => {
    const before = await prisma.user.count();
    const send = async (input: object) => {
      const { status, body } = await app.as(admin).post("/people", input);
      assert.equal(status, 400, JSON.stringify(body));
      return body.fields;
    };
    assert.ok((await send({ name: "Sin Datos" })).employeeCode);
    assert.equal((await send({ name: "A", phone: "5510000002" })).name, "Escribe el nombre completo.");
    assert.equal((await send({ name: "x".repeat(121), phone: "5510000002" })).name, "Escribe 120 caracteres como máximo.");
    assert.equal((await send({ name: "123", phone: "5510000002" })).name, "Escribe el nombre con letras.");
    assert.equal((await send({ name: "Ana", phone: "55" })).phone, "Escribe el celular con sus 10 dígitos.");
    assert.equal((await send({ name: "Ana", phone: "5510000002", hiredAt: "2026-02-31" })).hiredAt, "Escribe la fecha como 31/01/2026.");
    assert.ok((await send({ name: "Ana", phone: "5510000002", serviceId: "no-existe" })).serviceId);
    assert.ok((await send({ name: "Ana", phone: "5510000002", jobProfileId: "no-existe" })).jobProfileId);
    await send({ name: "Ana\u0000", phone: "5510000002" });
    await send({ name: "Ana\ud83d", phone: "5510000002" });
    await send({ name: "Ana", phone: "5510000002", serviceId: "\u0000" });
    assert.equal(await prisma.user.count(), before);
  });

  test("la misma alta a la vez deja una sola cuenta", async () => {
    const send = () => app.as(admin).post("/people", { name: "Gemelo Prueba", phone: "5510000003", email: "gemelo@pruebas.local" });
    const answers = await Promise.all([send(), send(), send()]);
    assert.deepEqual(answers.map((answer) => answer.status).sort(), [201, 409, 409]);
  });

  test("cada quien da de alta y ve solo lo que le toca", async () => {
    const teacher = await app.user({ name: "Inés Instruye", roles: ["TEACHER"], permissions: ["PEOPLE_VIEW", "PEOPLE_MANAGE"] });
    const mine = await app.service({ name: "Bodega Norte", managerIds: [teacher.id] });
    const foreign = await app.service({ name: "Bodega Ajena" });
    const hidden = await app.user({ name: "Persona Reservada", phone: "5510000010", employeeCode: "R-10" });
    await prisma.serviceAssignment.create({ data: { userId: hidden.id, serviceId: foreign.id } });

    const create = (input: object) => app.as(teacher).post("/people", { name: "Nuevo Guardia", phone: "5510000011", ...input });
    assert.equal((await create({ roles: ["TEACHER"] })).status, 403);
    assert.ok((await create({ serviceId: foreign.id })).body.fields.serviceId);
    const taken = await create({ phone: "5510000010" });
    assert.equal(taken.status, 409);
    assert.equal(taken.body.fields.phone, "Ese celular ya está registrado en otra cuenta.");
    const created = await create({ serviceId: mine.id });
    assert.equal(created.status, 201);

    const list = await app.as(teacher).get("/people?pageSize=100");
    assert.deepEqual(names(list.body.items), ["Nuevo Guardia"]);
    for (const answer of [
      await app.as(teacher).get(`/people/${hidden.id}`),
      await app.as(teacher).put(`/people/${hidden.id}`, { name: "Persona Reservada" }),
      await app.as(teacher).post(`/people/${hidden.id}/temporary-password`),
      await app.as(teacher).put(`/people/${hidden.id}/status`, { status: "DISABLED" })
    ]) {
      assert.equal(answer.status, 404);
    }
    // Lo puede encontrar para asignarle un curso, sin su contacto y sin buscarlo por él.
    const options = await app.as(teacher).get("/people/options?search=reservada");
    assert.deepEqual(options.body, [
      { id: hidden.id, name: "Persona Reservada", jobTitle: null, photoUrl: null, employeeCode: "R-10", serviceName: "Bodega Ajena" }
    ]);
    assert.deepEqual((await app.as(teacher).get("/people/options?search=5510000010")).body, []);

    // Solo mueve a la gente de sus servicios, y al sacarla no truena aunque ya no la vea.
    const guard = created.body.person.id;
    await prisma.user.update({ where: { id: guard }, data: { createdById: null } });
    assert.ok((await app.as(teacher).put(`/people/${guard}`, { name: "Nuevo Guardia", serviceId: foreign.id })).body.fields.serviceId);
    const out = await app.as(teacher).put(`/people/${guard}`, { name: "Nuevo Guardia", serviceId: null });
    assert.deepEqual([out.status, out.body.person.service], [200, null]);
    assert.equal((await app.as(teacher).get(`/people/${guard}`)).status, 404);

    const viewer = await app.user({ roles: ["ADMIN"], permissions: ["PEOPLE_VIEW"] });
    assert.equal((await app.as(viewer).post("/people", {})).status, 403);
    const file = (await app.as(viewer).get(`/people/${hidden.id}`)).body;
    assert.deepEqual([file.history, file.person.canEdit, file.person.grantableRoles], [null, false, []]);
  });

  test("la lista busca sin acentos, filtra por cómo van y llega completa por páginas", async () => {
    const service = await app.service({ name: "Planta Lista", clientName: "Cliente Lista" });
    const course = await app.course();
    const other = await app.course();
    const add = async (name: string, data: Parameters<typeof app.enroll>[2] | null, extra = {}) => {
      const user = await app.user({ name, ...extra });
      await prisma.serviceAssignment.create({ data: { userId: user.id, serviceId: service.id } });
      if (data) {
        await app.enroll(user.id, course.id, data);
      }
      return user;
    };
    await add("Lista Óscar Núñez", { status: "COMPLETED", completedAt: day(-3), accreditedAt: day(-3) }, { phone: "5510000020" });
    const both = await add("Lista Lía", { status: "COMPLETED", completedAt: day(-3), accreditedAt: day(-3), accreditedUntil: day(90) });
    await app.enroll(both.id, other.id, { status: "SUSPENDED" });
    await add("Lista Vencida", { status: "COMPLETED", completedAt: day(-400), accreditedAt: day(-400), accreditedUntil: day(-30) });
    const late = await add("Lista Tarde", { expiresAt: day(-2) });
    await app.enroll(late.id, other.id, { reinforcementPending: true });
    await add("Lista Vacía", null);
    await add("Lista Baja", { expiresAt: day(-2) }, { status: "DISABLED" });

    const get = async (query: string) => names((await app.as(admin).get(`/people?serviceId=${service.id}&${query}`)).body.items);
    assert.deepEqual(await get("search=NUNEZ%20oscar"), ["Lista Óscar Núñez"]);
    assert.deepEqual(await get("search=55%201000%200020"), ["Lista Óscar Núñez"]);
    assert.deepEqual(await get("training=READY"), ["Lista Lía", "Lista Óscar Núñez"]);
    assert.deepEqual(await get("training=OVERDUE"), ["Lista Tarde"]);
    assert.deepEqual(await get("training=REINFORCEMENT"), ["Lista Tarde"]);
    assert.deepEqual(await get("training=NONE"), ["Lista Vacía"]);
    assert.deepEqual(await get("status=DISABLED"), ["Lista Baja"]);
    assert.deepEqual(await get(`clientId=${service.clientId}&role=TEACHER`), []);

    const page = (number: number) => app.as(admin).get(`/people?serviceId=${service.id}&page=${number}&pageSize=4`);
    const [one, two] = [(await page(1)).body, (await page(2)).body];
    assert.deepEqual([one.total, one.items.length, two.items.length], [6, 4, 2]);
    assert.equal(new Set([...one.items, ...two.items].map((item: { id: string }) => item.id)).size, 6);
    const row = [...one.items, ...two.items].find((item: { name: string }) => item.name === "Lista Tarde");
    assert.deepEqual(row.training, { assigned: 2, accredited: 0, percent: 0, light: "RED", overdue: 1, reinforcement: 1 });

    const options = async (query: string) => names((await app.as(admin).get(`/people/options?serviceId=${service.id}&${query}`)).body);
    assert.deepEqual(await options(`courseId=${other.id}`), ["Lista Tarde"]);
    assert.deepEqual(new Set(await options(`courseId=${other.id}&exclude=enrolled`)), new Set(["Lista Lía", "Lista Óscar Núñez", "Lista Vacía", "Lista Vencida"]));
    assert.equal((await options("limit=2")).length, 2);

    // De costumbre salen colaboradores. Para nombrar a alguien se busca entre todas las cuentas.
    await app.user({ name: "Buscada Instructora", roles: ["TEACHER"] });
    const search = async (role: string) => names((await app.as(admin).get(`/people/options?search=buscada${role}`)).body);
    assert.deepEqual([await search(""), await search("&role=ANY")], [[], ["Buscada Instructora"]]);
  });

  test("corregir a alguien lo cambia de servicio, le pone al día sus cursos y dice el antes y el ahora", async () => {
    const [oldCourse, newCourse] = [await app.course({ title: "De la torre" }), await app.course({ title: "De la planta" })];
    const from = await app.service({ name: "Torre Uno", clientName: "Uno", courseIds: [oldCourse.id] });
    const to = await app.service({ name: "Planta Dos", clientName: "Dos", courseIds: [newCourse.id] });
    const guard = (await app.as(admin).post("/people", { name: "Mario Muda", phone: "5510000030", serviceId: from.id, position: "Guardia" })).body.person;
    const link = (await app.as(admin).post(`/people/${guard.id}/access-link`)).body.url.split("/activar/")[1];

    const saved = await app.as(admin).put(`/people/${guard.id}`, {
      name: "Mario Muda Ríos",
      phone: "5510000031",
      hiredAt: "01/02/2026",
      serviceId: to.id,
      position: "Jefe de turno"
    });
    assert.equal(saved.status, 200);
    const file = saved.body;
    assert.deepEqual([file.person.name, file.person.service.name, file.person.service.position], ["Mario Muda Ríos", "Planta Dos", "Jefe de turno"]);
    assert.deepEqual(file.services.map((item: { service: { name: string }; endedAt: string | null }) => [item.service.name, item.endedAt !== null]), [
      ["Planta Dos", false],
      ["Torre Uno", true]
    ]);
    const statuses = new Map(file.assignments.map((item: { course: { title: string }; status: string }) => [item.course.title, item.status]));
    assert.deepEqual([statuses.get("De la torre"), statuses.get("De la planta")], ["SUSPENDED", "NOT_STARTED"]);
    // El enlace salió al celular de antes: ya no abre la cuenta.
    assert.equal((await app.as(null).get(`/auth/invitation/${link}`)).body.code, "EXPIRED");
    assert.equal(
      file.history[0].summary,
      "Corrigió los datos de Mario Muda. Nombre: antes Mario Muda, ahora Mario Muda Ríos. Celular: antes 5510000030, ahora 5510000031. " +
        "Ingreso: antes vacío, ahora 1 feb 2026. Servicio: antes Torre Uno (Uno), ahora Planta Dos (Dos). " +
        "Puesto en el servicio: antes Guardia, ahora Jefe de turno."
    );

    // Lo que no se manda se queda, y guardar lo mismo no se anota ni le regresa un curso en pausa.
    const welcome = await app.course({ audience: "EVERYONE" });
    await app.enroll(guard.id, welcome.id, { status: "SUSPENDED" });
    const entries = (await history(guard.id)).length;
    const same = await app.as(admin).put(`/people/${guard.id}`, { name: "Mario Muda Ríos", hiredAt: file.person.hiredAt });
    assert.deepEqual([same.body.person.phone, same.body.person.hiredAt], ["5510000031", file.person.hiredAt]);
    assert.equal((await history(guard.id)).length, entries);
    assert.equal((await prisma.enrollment.findFirstOrThrow({ where: { userId: guard.id, courseId: welcome.id } })).status, "SUSPENDED");

    assert.match((await app.as(admin).put(`/people/${guard.id}`, { name: "Mario Muda Ríos", phone: "" })).body.error, /Falta con qué entrar/);
  });

  test("antes de cambiar a alguien de servicio dice qué cursos entran y cuáles quedan en pausa, sin tocar nada", async () => {
    const [left, shared, entering, forAll, own] = [
      await app.course({ title: "Solo de la bodega" }),
      await app.course({ title: "De los dos lados" }),
      await app.course({ title: "Solo del patio" }),
      await app.course({ title: "De toda la empresa", audience: "EVERYONE" }),
      await app.course({ title: "Asignado aparte" })
    ];
    const from = await app.service({ name: "Bodega Previa", courseIds: [left.id, shared.id, forAll.id] });
    const to = await app.service({ name: "Patio Previo", courseIds: [shared.id] });
    await prisma.serviceCourse.create({ data: { serviceId: to.id, courseId: entering.id, positions: ["Jefe de turno"] } });
    const guard = (await app.as(admin).post("/people", { name: "Petra Previa", phone: "5510000035", serviceId: from.id })).body.person;
    await app.enroll(guard.id, own.id);

    const titles = (list: Array<{ title: string }>) => list.map((item) => item.title);
    const preview = async (query: string, who = admin) => {
      const { body } = await app.as(who).get(`/people/${guard.id}/move?${query}`);
      return [titles(body.enter), titles(body.pause)];
    };
    const state = async () => ({
      courses: await prisma.enrollment.findMany({ where: { userId: guard.id }, orderBy: { id: "asc" } }),
      services: (await person(guard.id)).serviceAssignments,
      notices: await prisma.notification.count({ where: { userId: guard.id } }),
      emails: await prisma.notificationLog.count()
    });
    const before = await state();
    // Lo que es para toda la empresa y lo que se asignó aparte no se va con el servicio.
    assert.deepEqual(await preview(`serviceId=${to.id}`), [[], ["Solo de la bodega"]]);
    assert.deepEqual(await preview(`serviceId=${to.id}&position=jefe de turno`), [["Solo del patio"], ["Solo de la bodega"]]);
    assert.deepEqual(await preview("serviceId="), [[], ["De los dos lados", "Solo de la bodega"]]);
    assert.deepEqual(await preview(`serviceId=${from.id}`), [[], []]);
    assert.deepEqual(await state(), before);

    const saved = (await app.as(admin).put(`/people/${guard.id}`, { name: "Petra Previa", serviceId: to.id, position: "Jefe de turno" })).body;
    const now = new Map(saved.assignments.map((item: { course: { title: string }; status: string }) => [item.course.title, item.status]));
    assert.deepEqual([now.get("Solo del patio"), now.get("Solo de la bodega"), now.get("De toda la empresa")], ["NOT_STARTED", "SUSPENDED", "NOT_STARTED"]);
  });

  test("suspender cierra todo en el momento y reactivar lo regresa como estaba", async () => {
    const course = await app.course();
    const service = await app.service({ courseIds: [course.id] });
    const guard = await app.user({ name: "Saúl Suspende", email: "saul@pruebas.local", passwordHash, lastLoginAt: day(-1) });
    await prisma.serviceAssignment.create({ data: { userId: guard.id, serviceId: service.id } });
    await prisma.pushSubscription.create({ data: { userId: guard.id, endpoint: "https://avisos.local/1", p256dh: "a", auth: "b" } });
    const link = (await app.as(admin).post(`/people/${guard.id}/access-link`)).body.url.split("/recuperar/")[1];
    const status = (value: string, who = admin) => app.as(who).put(`/people/${guard.id}/status`, { status: value });

    assert.deepEqual((await Promise.all([status("DISABLED"), status("DISABLED")])).map((answer) => answer.status), [200, 200]);
    assert.equal((await app.as(guard).get("/me")).status, 401);
    assert.equal((await login("saul@pruebas.local", PASSWORD)).body.code, "DISABLED");
    assert.equal(await prisma.pushSubscription.count({ where: { userId: guard.id } }), 0);
    assert.equal((await app.as(null).post(`/auth/invitation/${link}/activate`, { password: "otra-clave-77" })).status, 410);
    for (const action of ["access-link", "temporary-password"]) {
      assert.equal((await app.as(admin).post(`/people/${guard.id}/${action}`)).status, 409);
    }

    assert.equal((await status("ACTIVE")).status, 200);
    assert.equal((await app.as(null).get(`/auth/invitation/${link}`)).body.code, "EXPIRED");
    assert.equal((await login("saul@pruebas.local", PASSWORD)).status, 200);
    assert.equal(await prisma.enrollment.count({ where: { userId: guard.id, courseId: course.id, status: "ACTIVE" } }), 1);
    assert.deepEqual((await history(guard.id)).map((item) => item.action), ["USER_ACCESS_SENT", "USER_STATUS_CHANGED", "USER_STATUS_CHANGED"]);

    // Quien nunca activó su cuenta vuelve a quedar como invitado, y no se activa sin su enlace.
    const invited = await app.user({ name: "Ivo Invitado", status: "INVITED" });
    const put = (value: string) => app.as(admin).put(`/people/${invited.id}/status`, { status: value });
    assert.equal((await put("ACTIVE")).body.code, "INVITED");
    await put("DISABLED");
    await put("ACTIVE");
    assert.equal((await person(invited.id)).status, "INVITED");
  });

  test("nadie toca a quien administra, y nunca falta un superadministrador", async () => {
    const other = await app.user({ name: "Otro Administra", roles: ["ADMIN"] });
    const teacher = await app.user({ name: "Tita Instruye", roles: ["TEACHER"] });
    for (const target of [other, root]) {
      for (const answer of [
        await app.as(admin).put(`/people/${target.id}/status`, { status: "DISABLED" }),
        await app.as(admin).post(`/people/${target.id}/temporary-password`),
        await app.as(admin).post(`/people/${target.id}/access-link`),
        await app.as(admin).put(`/people/${target.id}/roles`, { roles: ["STUDENT"] }),
        await app.as(admin).put(`/people/${target.id}`, { name: "Cambiado", email: "robo@pruebas.local" }),
        await app.as(admin).delete(`/people/${target.id}`)
      ]) {
        assert.equal(answer.status, 403);
        assert.match(answer.body.error, /superadministrador/);
      }
    }
    assert.match((await app.as(root).put(`/people/${root.id}/status`, { status: "DISABLED" })).body.error, /tu propia cuenta/);
    assert.equal((await app.as(root).put(`/people/${root.id}/roles`, { roles: ["ADMIN"] })).status, 403);

    // Dos superadministradores se quitan el acceso al mismo tiempo: uno se queda.
    const second = await app.user({ name: "Segunda Raíz", roles: ["SUPERADMIN"] });
    const [one, two] = await Promise.all([
      app.as(root).put(`/people/${second.id}/status`, { status: "DISABLED" }),
      app.as(second).put(`/people/${root.id}/roles`, { roles: ["ADMIN"] })
    ]);
    assert.equal([one, two].filter((answer) => answer.status === 200).length, 1);
    assert.equal([one, two].find((answer) => answer.status !== 200)!.body.code, "LAST_SUPERADMIN");
    assert.equal(await prisma.user.count({ where: { status: "ACTIVE", roles: { some: { role: "SUPERADMIN" } } } }), 1);
    await prisma.user.update({ where: { id: root.id }, data: { roles: { deleteMany: {}, create: { role: "SUPERADMIN" } }, status: "ACTIVE", tokenVersion: 0 } });

    // Un instructor sí lo administra quien tiene ese permiso.
    const people = await app.user({ roles: ["ADMIN"], permissions: ["PEOPLE_VIEW", "PEOPLE_MANAGE"] });
    assert.equal((await app.as(people).put(`/people/${teacher.id}/status`, { status: "DISABLED" })).status, 403);
    assert.equal((await app.as(admin).put(`/people/${teacher.id}/status`, { status: "DISABLED" })).status, 200);
  });

  test("los roles se guardan completos y cada quien reparte solo lo que tiene", async () => {
    const welcome = await app.course({ audience: "EVERYONE" });
    const limited = await app.user({ name: "Lola Limitada", roles: ["ADMIN"], permissions: ["INSTRUCTORS_MANAGE", "PEOPLE_VIEW", "TRAINING_RELEASE"] });
    const guard = await app.user({ name: "Rita Asciende" });
    const put = (who: TestUser, roles: string[]) => app.as(who).put(`/people/${guard.id}/roles`, { roles });

    assert.equal((await put(limited, ["ADMIN", "STUDENT"])).status, 403);
    assert.equal((await put(limited, ["TEACHER"])).status, 403, "no puede quitarle el de colaborador");
    assert.equal((await put(limited, ["STUDENT", "TEACHER", "TEACHER"])).status, 200);
    assert.equal((await put(limited, ["TEACHER", "STUDENT"])).status, 200);
    const promoted = await person(guard.id);
    assert.deepEqual(promoted.roles.map((item) => item.role).sort(), ["STUDENT", "TEACHER"]);
    // Nadie da lo que no tiene: empieza sin los permisos que le faltan a quien la nombró.
    assert.deepEqual([...promoted.permissions].sort(), ["PEOPLE_VIEW", "TRAINING_RELEASE"]);
    assert.equal(promoted.permissionsSetById, limited.id);
    assert.equal(await prisma.enrollment.count({ where: { userId: guard.id, courseId: welcome.id, status: "ACTIVE" } }), 1);

    // Con un cargo nuevo empieza con los de costumbre de ese cargo.
    assert.equal((await put(root, ["ADMIN", "STUDENT"])).status, 200);
    assert.equal((await person(guard.id)).permissionsSetAt, null);
    const again = async () => app.as({ ...guard, token: signSession(app.server, await person(guard.id)) });
    assert.ok((await (await again()).get("/me")).body.permissions.includes("PEOPLE_MANAGE"));
    assert.equal((await put(root, ["STUDENT"])).status, 200);
    assert.equal((await (await again()).get("/people")).status, 403);
    assert.deepEqual((await history(guard.id)).map((item) => item.summary), [
      "Le dio a Rita Asciende el rol de Instructor. Antes tenía el rol de Colaborador.",
      "Le dio a Rita Asciende el rol de Administración. Antes tenía los roles de Instructor y Colaborador.",
      "Le quitó a Rita Asciende el rol de Instructor. Antes tenía los roles de Instructor y Colaborador.",
      "Le quitó a Rita Asciende el rol de Administración. Antes tenía los roles de Administración y Colaborador."
    ]);
  });

  test("al nombrar a alguien deja de servir todo lo que ya abría su cuenta", async () => {
    const helper = await app.user({ name: "Rosa Recluta", roles: ["ADMIN"], permissions: ["PEOPLE_VIEW", "PEOPLE_MANAGE"] });
    const works = async (url: string) => (await app.as(null).get(`/auth/invitation/${url.split("/").at(-1)}`)).status === 200;
    const linkBy = async (who: TestUser, id: string): Promise<string> => (await app.as(who).post(`/people/${id}/access-link`)).body.url;
    const name = (id: string, roles: string[]) => app.as(root).put(`/people/${id}/roles`, { roles });

    // Quien la dio de alta se quedó con su enlace, su sesión y su contraseña temporal.
    const chosen = await app.user({ name: "Alma Asciende", status: "INVITED" });
    const kept = await linkBy(helper, chosen.id);
    assert.deepEqual((await name(chosen.id, ["ADMIN"])).body, { ok: true, needsLink: true });
    assert.equal(await works(kept), false);
    const fresh = await linkBy(root, chosen.id);
    assert.equal(await works(fresh), true);
    // El que sacó quien la nombra sigue sirviendo: apenas se lo mandó.
    assert.deepEqual((await name(chosen.id, ["ADMIN", "TEACHER"])).body, { ok: true, needsLink: false });
    assert.equal(await works(fresh), true);

    const temporary = await app.user({ name: "Tomás Temporal", employeeCode: "T-901", status: "INVITED" });
    const { password } = (await app.as(helper).post(`/people/${temporary.id}/temporary-password`)).body;
    assert.equal((await name(temporary.id, ["TEACHER"])).body.needsLink, true);
    assert.equal((await login("t-901", password)).status, 401);
    assert.deepEqual([(await person(temporary.id)).status, (await person(temporary.id)).mustChangePassword], ["INVITED", false]);

    // Quien ya entraba con la suya vuelve a entrar con la suya.
    const own = await app.user({ name: "Olga Propia", employeeCode: "T-902", passwordHash });
    await prisma.pushSubscription.create({ data: { userId: own.id, endpoint: "https://avisos.local/olga", p256dh: "a", auth: "b" } });
    assert.equal((await name(own.id, ["STUDENT", "TEACHER"])).body.needsLink, false);
    assert.equal((await app.as(own).get("/me")).status, 401);
    assert.equal(await prisma.pushSubscription.count({ where: { userId: own.id } }), 0);
    const entered = await login("t-902", PASSWORD);
    assert.equal(entered.status, 200);
    // Quitarle un cargo no la saca, y sumarle un permiso sí.
    const inside = app.as({ ...own, token: entered.body.token });
    const less = await app.as(root).put(`/staff/${own.id}/permissions`, { permissions: ["PEOPLE_VIEW"] });
    assert.deepEqual([less.body.needsLink, (await inside.get("/me")).status], [false, 200]);
    const more = await app.as(root).put(`/staff/${own.id}/permissions`, { permissions: ["PEOPLE_VIEW", "COURSES_ALL"] });
    assert.deepEqual([more.body.needsLink, more.body.permissions], [false, ["COURSES_ALL", "PEOPLE_VIEW"]]);
    assert.equal((await inside.get("/me")).status, 401);
  });

  test("con permiso de editar no se toma la cuenta de quien puede más, ni la de gente ajena", async () => {
    const limited = await app.user({ name: "Lola Limitada", roles: ["ADMIN"], permissions: ["PEOPLE_VIEW", "PEOPLE_MANAGE", "INSTRUCTORS_MANAGE"] });
    const [strong, equal] = [await app.user({ name: "Inés Instruye", roles: ["TEACHER"] }), await app.user({ roles: ["TEACHER"], permissions: ["PEOPLE_VIEW"] })];
    const refused = await app.as(limited).post(`/people/${strong.id}/temporary-password`);
    assert.equal(refused.status, 403);
    assert.match(refused.body.error, /permisos que tú no tienes/);
    assert.equal((await app.as(limited).post(`/people/${equal.id}/temporary-password`)).status, 200);
    const manageable = async (id: string) => (await app.as(limited).get(`/staff/${id}`)).body.manageable;
    assert.deepEqual([await manageable(strong.id), await manageable(equal.id)], [false, true]);

    // Un instructor ve el expediente de quien toma su curso, y su cuenta sigue siendo de otro servicio.
    const teacher = await app.user({ roles: ["TEACHER"], permissions: ["PEOPLE_VIEW", "PEOPLE_MANAGE"] });
    const course = await app.course({ teacherId: teacher.id });
    const service = await app.service({ managerIds: [(await app.user({ roles: ["TEACHER"] })).id] });
    const guard = await app.user({ name: "De Otro Servicio" });
    await prisma.serviceAssignment.create({ data: { userId: guard.id, serviceId: service.id } });
    await app.enroll(guard.id, course.id);
    assert.equal((await app.as(teacher).get(`/people/${guard.id}`)).body.person.canEdit, false);
    assert.equal((await app.as(teacher).post(`/people/${guard.id}/access-link`)).status, 403);
  });

  test("el expediente solo ofrece editar a quien de verdad puede", async () => {
    const editor = await app.user({ roles: ["ADMIN"], permissions: ["PEOPLE_VIEW", "PEOPLE_MANAGE", "INSTRUCTORS_MANAGE"] });
    const [guard, teacher] = [await app.user(), await app.user({ roles: ["TEACHER"] })];
    for (const [person, can] of [[guard, true], [teacher, false]] as const) {
      const file = (await app.as(editor).get(`/people/${person.id}`)).body as PersonFile;
      const saved = await app.as(editor).put(`/people/${person.id}`, { name: person.displayName, email: file.person.email });
      assert.deepEqual([file.person.canEdit, saved.status], [can, can ? 200 : 403]);
    }
  });

  test("el número de empleado de una persona no puede ser el celular de otra", async () => {
    const [phone, code] = ["5510008001", "5510008002"];
    await app.user({ name: "Con Celular", phone });
    await app.user({ name: "Con Número", employeeCode: code });
    const add = (body: object) => app.as(admin).post("/people", { name: "Nueva Persona", ...body });
    const first = await add({ employeeCode: "55 1000 8001" });
    assert.deepEqual([first.status, first.body.fields.employeeCode], [409, "Ese número de empleado es el celular de Con Celular. Escribe otro."]);
    const second = await add({ phone: "55 1000 8002" });
    assert.deepEqual([second.status, second.body.fields.phone], [409, "Ese celular es el número de empleado de Con Número. Escribe otro."]);
    // La misma persona sí puede usar su celular como número de empleado.
    assert.equal((await add({ phone: "55 1000 8003", employeeCode: "5510008003" })).status, 201);
  });

  test("una contraseña temporal deja entrar una vez y obliga a cambiarla", async () => {
    const guard = await app.user({ name: "Tere Temporal", employeeCode: "T-900", email: null, status: "INVITED" });
    const link = (await app.as(admin).post(`/people/${guard.id}/access-link`)).body.url.split("/activar/")[1];
    const { password } = (await app.as(admin).post(`/people/${guard.id}/temporary-password`)).body;
    assert.match(password, /^[a-z]+-[a-z]+-[a-z]+-\d{4}$/);
    assert.equal((await app.as(null).get(`/auth/invitation/${link}`)).status, 410);
    const session = await login("t-900", password);
    assert.equal(session.body.user.mustChangePassword, true);
    const me = app.as({ ...guard, token: session.body.token });
    assert.equal((await me.get("/me/courses")).body.code, "PASSWORD_CHANGE_REQUIRED");
    const chosen = await me.post("/me/password", { newPassword: "mi-clave-propia" });
    assert.equal(chosen.status, 200);
    assert.equal((await login("t-900", password)).status, 401);
    assert.doesNotMatch(JSON.stringify(await history(guard.id)), new RegExp(password));
  });

  test("solo se borra una cuenta que nadie usó", async () => {
    const course = await app.course({ audience: "EVERYONE" });
    const mistake = (await app.as(admin).post("/people", { name: "Alta Equivocada", phone: "5510000050" })).body.person;
    const used = await app.user({ name: "Con Historia", status: "INVITED" });
    await app.enroll(used.id, course.id, { progressPercent: 50 });
    const entered = await app.user({ name: "Ya Entró", lastLoginAt: day(-1) });
    for (const target of [used, entered]) {
      const refused = await app.as(admin).delete(`/people/${target.id}`);
      assert.deepEqual([refused.status, refused.body.code], [409, "HAS_HISTORY"]);
      assert.match(refused.body.error, /Suspende su cuenta/);
    }
    const [one, two] = await Promise.all([app.as(admin).delete(`/people/${mistake.id}`), app.as(admin).delete(`/people/${mistake.id}`)]);
    assert.ok([one.status, two.status].includes(200));
    assert.ok([200, 404, 409].includes(one.status) && [200, 404, 409].includes(two.status));
    assert.equal(await prisma.enrollment.count({ where: { userId: mistake.id } }), 0);
    assert.equal((await history(mistake.id)).at(-1)!.action, "USER_DELETED");
  });

  test("el expediente junta todo lo de la persona, sin la vista previa de un examen", async () => {
    const course = await app.course({ title: "Rondines" });
    const next = await app.course({ title: "Mando" });
    const quiz = await app.quiz(course.id);
    const [level1, level2] = [
      await prisma.jobProfile.create({ data: { name: "Puesto base", level: 50 } }),
      await prisma.jobProfile.create({ data: { name: "Puesto siguiente", level: 51, courses: { create: [{ courseId: course.id }, { courseId: next.id }] } } })
    ];
    const guard = await app.user({ name: "Eva Expediente", jobProfileId: level1.id, phone: "5510000060" });
    await app.enroll(guard.id, course.id, { status: "COMPLETED", progressPercent: 100, scorePercent: 90, completedAt: day(-1), accreditedAt: day(-1) });
    const attempt = { userId: guard.id, quizId: quiz.id, status: "PASSED", scorePercent: 90, submittedAt: day(-1) } as const;
    await prisma.quizAttempt.create({
      data: { ...attempt, topicScores: [{ topic: "Bitácora", correct: 4, total: 5, percent: 80 }] }
    });
    await prisma.quizAttempt.create({ data: { ...attempt, preview: true } });
    await prisma.trainingSession.create({
      data: {
        title: "Práctica en sitio",
        startsAt: day(-2),
        instructorId: admin.id,
        attendances: { create: { userId: guard.id, attended: true, practiceOk: true, notes: "Bien" } }
      }
    });
    await prisma.trainingSession.create({ data: { title: "Cancelada", startsAt: day(3), status: "CANCELLED", attendances: { create: { userId: guard.id } } } });
    await prisma.auditEvent.create({ data: { action: "ENROLLMENT_GRANTED", summary: "Asignó Rondines a 2 personas.", metadata: { userIds: ["otra", guard.id] } } });

    const file = (await app.as(admin).get(`/people/${guard.id}`)).body;
    assert.deepEqual([file.person.canEdit, file.person.grantableRoles, file.person.jobProfile.name], [true, ["TEACHER", "STUDENT"], "Puesto base"]);
    assert.deepEqual([file.assignments.length, file.attempts.length, file.growth.averageScore], [1, 1, 90]);
    assert.deepEqual(file.topics, [{ topic: "Bitácora", correct: 4, total: 5, percent: 80 }]);
    assert.deepEqual(file.sessions.map((item: { title: string; instructorName: string; practiceOk: boolean }) => [item.title, item.instructorName, item.practiceOk]), [
      ["Práctica en sitio", "Ada Administra", true]
    ]);
    assert.deepEqual([file.nextProfile.name, file.nextProfile.done, file.nextProfile.total, file.nextProfile.missing[0].title], ["Puesto siguiente", 1, 2, "Mando"]);
    assert.deepEqual(file.history.map((item: { summary: string }) => item.summary), ["Asignó Rondines a 2 personas."]);
    assert.ok(level2.id && !JSON.stringify(file).includes("passwordHash"));
  });

  test("la foto y las constancias de fuera se guardan una vez y se borran del servidor al quitarlas", async () => {
    const guard = await app.user({ name: "Pía Papeles" });
    const photo = await app.as(admin).upload(`/people/${guard.id}/photo`, JPG);
    assert.equal((await app.as(null).get(photo.body.photoUrl)).status, 200);
    assert.equal((await app.as(guard).get("/me")).body.photoUrl.split("?")[0], photo.body.photoUrl.split("?")[0]);

    const send = (fields: Record<string, string>) => app.as(admin).upload(`/people/${guard.id}/external-certificates`, PDF, fields);
    const fields = { title: "Primeros auxilios", issuer: "Instituto Ficticio", issuedAt: "15/03/2026", validUntil: "2028-03-15" };
    assert.ok((await send({ ...fields, title: " " })).body.fields.title);
    assert.ok((await send({ ...fields, validUntil: "2020-01-01" })).body.fields.validUntil);
    const [one, two] = await Promise.all([send(fields), send(fields)]);
    assert.equal(one.status, 200);
    assert.equal(one.body.id, two.body.id);
    assert.equal(await prisma.externalCertificate.count({ where: { userId: guard.id } }), 1);
    const file = (await app.as(admin).get(`/people/${guard.id}`)).body;
    assert.equal(file.externalCertificates[0].file.title, "Primeros auxilios");
    assert.equal((await app.as(null).get(one.body.file.url)).status, 200);

    const outsider = await app.user({ roles: ["TEACHER"], permissions: ["PEOPLE_MANAGE"] });
    assert.equal((await app.as(outsider).delete(`/external-certificates/${one.body.id}`)).status, 404);
    const { storageKey } = await prisma.asset.findUniqueOrThrow({ where: { id: one.body.file.id } });
    assert.equal((await app.as(admin).delete(`/external-certificates/${one.body.id}`)).status, 200);
    assert.equal(existsSync(path.join(app.config.localStorageRoot, storageKey)), false);
  });
}
