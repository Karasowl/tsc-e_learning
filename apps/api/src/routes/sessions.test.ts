import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import type { SessionDetail } from "../contract.js";
import { forgetSettings } from "../lib/settings.js";
import { storagePath } from "../lib/storage.js";
import { endOfLocalDay } from "../lib/time.js";
import { startApp, type TestUser } from "../test/harness.js";
import { jpg } from "../test/images.js";

const app = await startApp();
const HOUR = 3_600_000;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);

if (app) {
  const { prisma } = app;
  const enrollmentOf = (userId: string, courseId: string) =>
    prisma.enrollment.findUnique({ where: { userId_courseId: { userId, courseId } } });
  const titlesOf = async (userId: string) =>
    (await prisma.notification.findMany({ where: { userId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })).map((item) => item.title);
  const trainer = (name: string) => app.user({ name, roles: ["TEACHER"], permissions: ["TRAINING_RELEASE"] });
  const people = (names: string[]) => Promise.all(names.map((name) => app.user({ name })));
  const mark = (user: TestUser, attended: boolean | null, practiceOk: boolean | null = null) => ({ userId: user.id, attended, practiceOk });
  const listOf = (session: SessionDetail) =>
    Object.fromEntries(session.attendances.map(({ person, attended, practiceOk }) => [person.name, [attended, practiceOk]]));

  test("de programar a cerrar: avisa a los citados, pasa lista y a quien asistió le cuenta la capacitación", async () => {
    const teacher = await trainer("Lía Soto");
    const course = await app.course({ title: "Rondines", teacherId: teacher.id, requiresSession: true, defaultDueDays: 10 });
    const service = await app.service({ name: "Plaza Norte", managerIds: [teacher.id] });
    const [ana, beto, caro, dora, late] = (await people(["Ana", "Beto", "Caro", "Dora", "Eva"])) as [TestUser, TestUser, TestUser, TestUser, TestUser];
    await app.enroll(ana.id, course.id, { dueDays: 10 });
    const input = {
      title: "Práctica de rondines",
      courseId: course.id,
      serviceId: service.id,
      place: "Caseta 3",
      startsAt: later(48).toISOString(),
      durationMin: 90,
      topics: ["Recorridos", "Bitácora", "recorridos "],
      userIds: [ana.id, beto.id, caro.id]
    };
    const as = app.as(teacher);

    // Dos toques seguidos: una sola sesión y un solo aviso.
    const [first, second] = await Promise.all([as.post("/sessions", input), as.post("/sessions", input)]);
    assert.deepEqual([first!.status, second!.status, first!.body.id], [201, 201, second!.body.id]);
    const session: SessionDetail = first!.body;
    assert.deepEqual([session.instructor?.name, session.topics.length, session.people, session.canManage], ["Lía Soto", 2, 3, true]);
    assert.deepEqual(await titlesOf(ana.id), ["Tienes capacitación: Práctica de rondines"]);
    const url = `/sessions/${session.id}`;
    assert.equal((await as.put(`${url}/attendance`, { items: [mark(ana, true)] })).status, 409);
    assert.equal((await as.post(`${url}/close`)).status, 409);

    // Cambia el lugar, entra Dora y sale Caro. Lo que no se manda se queda como estaba.
    const base = { title: input.title, startsAt: input.startsAt };
    const moved = await as.put(url, { ...base, place: "Caseta 5", userIds: [ana.id, beto.id, dora.id] });
    assert.deepEqual([moved.body.place, moved.body.durationMin, moved.body.course.title], ["Caseta 5", 90, "Rondines"]);
    assert.deepEqual(await titlesOf(ana.id), ["Tienes capacitación: Práctica de rondines", "Cambió tu capacitación: Práctica de rondines"]);
    assert.deepEqual(await titlesOf(dora.id), ["Tienes capacitación: Práctica de rondines"]);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { action: "TRAINING_SESSION_CHANGED" }, orderBy: { createdAt: "desc" } });
    assert.match(event.summary, /Citó a Dora\. Quitó a Caro\. Lugar: antes Caseta 3, ahora Caseta 5\.$/);

    // Ya fue: se pasa lista y se agrega a quien llegó de última hora. Lo que ya pasó no se avisa.
    const startsAt = later(-1);
    const past = { title: input.title, startsAt: startsAt.toISOString() };
    await as.put(url, { ...past, userIds: [ana.id, beto.id, dora.id] });
    assert.equal((await titlesOf(ana.id)).length, 2);
    const listed = await as.put(`${url}/attendance`, { items: [mark(ana, true, true), mark(beto, false, true), mark(late, true, false)] });
    assert.deepEqual(listOf(listed.body), { Ana: [true, true], Beto: [false, null], Dora: [null, null], Eva: [true, false] });
    // Una pantalla vieja que no trae a Eva no le borra la asistencia.
    const kept = await as.put(url, { ...past, userIds: [ana.id, dora.id] });
    assert.deepEqual(Object.keys(listOf(kept.body)), ["Ana", "Beto", "Dora", "Eva"]);

    const closed = await Promise.all([as.post(`${url}/close`), as.post(`${url}/close`)]);
    assert.deepEqual(closed.map((item) => [item.status, item.body.status, item.body.attended]), [[200, "DONE", 2], [200, "DONE", 2]]);
    assert.deepEqual(listOf(closed[0]!.body).Dora, [false, null]);
    const deadline = endOfLocalDay(startsAt, 10).toISOString();
    for (const person of [ana, late]) {
      const enrollment = (await enrollmentOf(person.id, course.id))!;
      assert.deepEqual(
        [enrollment.trainedAt?.toISOString(), enrollment.trainedById, enrollment.expiresAt?.toISOString()],
        [startsAt.toISOString(), teacher.id, deadline]
      );
    }
    assert.equal(await enrollmentOf(beto.id, course.id), null);
    assert.deepEqual((await titlesOf(ana.id)).slice(2), ["Ya puedes acreditar Rondines"]);
    assert.deepEqual(await titlesOf(late.id), ["Curso nuevo: Rondines"]);

    // Cerrada solo se corrige quién asistió: a Beto le cuenta desde ahora y a Eva deja de contarle.
    assert.equal((await as.put(url, { ...past, userIds: [ana.id] })).status, 409);
    assert.equal((await as.post(`${url}/cancel`)).status, 409);
    const fixed = await as.put(`${url}/attendance`, { items: [mark(beto, true), mark(late, null)] });
    assert.deepEqual([fixed.body.attended, listOf(fixed.body).Eva], [2, [false, null]]);
    assert.equal((await enrollmentOf(beto.id, course.id))?.trainedAt?.toISOString(), startsAt.toISOString());
    const undone = (await enrollmentOf(late.id, course.id))!;
    assert.deepEqual([undone.trainedAt, undone.trainedById, undone.expiresAt, undone.status], [null, null, null, "ACTIVE"]);
  });

  test("la lista dice cómo va cada quien con el curso y con qué fecha límite queda al cerrarla", async () => {
    const teacher = await trainer("Iris Luna");
    const course = await app.course({ title: "Rondines", teacherId: teacher.id, requiresSession: true, defaultDueDays: 10 });
    const all = await people(["Ana", "Beto", "Caro", "Dora", "Eva", "Fer"]);
    const [ana, beto, , dora, eva, fer] = all as [TestUser, TestUser, TestUser, TestUser, TestUser, TestUser];
    const own = later(24 * 15);
    await app.enroll(ana.id, course.id, { dueDays: 20 });
    await app.enroll(beto.id, course.id, { status: "COMPLETED", completedAt: later(-100), progressPercent: 100 });
    await app.enroll(dora.id, course.id, { status: "SUSPENDED", pauseReason: "MANUAL", dueDays: 20 });
    await app.enroll(eva.id, course.id, { status: "COMPLETED", completedAt: later(-1000), accreditedAt: later(-1000), accreditedUntil: later(-10) });
    await app.enroll(fer.id, course.id, { trainedAt: later(-200), expiresAt: own });
    const startsAt = later(-2);
    const as = app.as(teacher);
    const input = { title: "Práctica", startsAt: startsAt.toISOString(), userIds: all.map((person) => person.id) };
    const session = (await as.post("/sessions", { ...input, courseId: course.id })).body as SessionDetail;
    const byName = <T>(detail: SessionDetail, read: (item: SessionDetail["attendances"][number]) => T) =>
      Object.fromEntries(detail.attendances.map((item) => [item.person.name, read(item)]));
    assert.deepEqual(byName(session, ({ training }) => training && [training.status, training.dueAt]), {
      Ana: ["WAITING_SESSION", null],
      Beto: ["COMPLETED", null],
      Caro: null,
      Dora: ["SUSPENDED", null],
      Eva: ["EXPIRED", null],
      Fer: ["NOT_STARTED", own.toISOString()]
    });
    // A quien esperaba le corren sus días. A quien empieza, retoma o renueva, los del curso.
    const [mine, usual] = [20, 10].map((days) => endOfLocalDay(startsAt, days).toISOString());
    const promised = byName(session, ({ dueIfAttends }) => dueIfAttends);
    assert.deepEqual(promised, { Ana: mine, Beto: null, Caro: usual, Dora: usual, Eva: usual, Fer: null });

    await as.put(`/sessions/${session.id}/attendance`, { items: all.map((person) => mark(person, true)) });
    const closed = byName((await as.post(`/sessions/${session.id}/close`)).body, ({ training }) => training && [training.status, training.dueAt]);
    assert.deepEqual(closed, {
      Ana: ["NOT_STARTED", promised.Ana],
      Beto: ["COMPLETED", null],
      Caro: ["NOT_STARTED", promised.Caro],
      Dora: ["NOT_STARTED", promised.Dora],
      Eva: ["NOT_STARTED", promised.Eva],
      Fer: ["NOT_STARTED", own.toISOString()]
    });
    // Sin curso no hay nada que contar.
    const plain = (await as.post("/sessions", { ...input, title: "Plática", userIds: [ana.id] })).body as SessionDetail;
    assert.deepEqual(byName(plain, ({ training, dueIfAttends }) => [training, dueIfAttends]), { Ana: [null, null] });
  });

  test("cada quien ve y cambia las sesiones que le tocan", async () => {
    const [admin, outsider] = [await app.user({ roles: ["ADMIN"] }), await trainer("Otra persona")];
    const [giver, author, manager] = [
      await trainer("Quien imparte"),
      await app.user({ name: "Del curso", roles: ["TEACHER"], permissions: ["COURSES_CREATE"] }),
      await trainer("Del servicio")
    ];
    const course = await app.course({ title: "Extintores", teacherId: author.id });
    const service = await app.service({ managerIds: [manager.id], courseIds: [course.id] });
    const [one, two, gone] = [await app.user(), await app.user(), await app.user({ name: "Hugo Baja", status: "DISABLED" })];
    const input = { title: "Uso de extintores", courseId: course.id, serviceId: service.id, instructorId: giver.id, startsAt: later(30).toISOString(), userIds: [one.id] };
    const created = await app.as(admin).post("/sessions", input);
    assert.equal(created.status, 201);
    const url = `/sessions/${created.body.id}`;
    // Quien la va a dar también se entera.
    assert.deepEqual(await titlesOf(giver.id), ["Tienes capacitación: Uso de extintores"]);

    for (const [user, canManage] of [[giver, true], [author, false], [manager, true]] as const) {
      const seen = await app.as(user).get(url);
      assert.deepEqual([seen.status, seen.body.canManage], [200, canManage]);
      assert.equal((await app.as(user).get("/sessions")).body.total, 1);
    }
    assert.equal((await app.as(author).post(`${url}/cancel`)).status, 403);
    const outside = app.as(outsider);
    assert.equal((await outside.get("/sessions")).body.total, 0);
    const blocked = [
      await outside.get(url),
      await outside.get(`${url}/sheet.pdf`),
      await outside.put(url, input),
      await outside.put(`${url}/attendance`, { items: [mark(one, true)] }),
      await outside.post(`${url}/close`),
      await outside.post(`${url}/cancel`),
      await outside.upload(`${url}/evidence`, { name: "a.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.7 de prueba") })
    ];
    assert.deepEqual(blocked.map((item) => item.status), blocked.map(() => 404));

    // Quien responde por un servicio da cualquier curso, pero solo a su gente.
    await prisma.serviceAssignment.create({ data: { userId: one.id, serviceId: service.id } });
    const mine = { title: "Repaso", startsAt: later(5).toISOString(), userIds: [one.id, two.id] };
    const repeat = await app.as(manager).post("/sessions", { ...mine, courseId: course.id, userIds: [one.id] });
    assert.equal(repeat.status, 201);
    assert.equal((await app.as(manager).put(`/sessions/${repeat.body.id}`, { ...mine, courseId: course.id })).status, 403);
    assert.equal((await app.as(manager).put(`/sessions/${repeat.body.id}`, { ...mine, courseId: null })).status, 200);
    const rejected = [
      [app.as(manager), { ...mine, courseId: course.id }, 403],
      [outside, { ...mine, courseId: course.id, userIds: [one.id] }, 403],
      [outside, { ...mine, serviceId: service.id }, 400],
      [outside, { ...mine, instructorId: giver.id }, 403],
      [app.as(admin), { ...mine, instructorId: one.id }, 400],
      [app.as(admin), { ...mine, userIds: [gone.id] }, 400],
      [app.as(admin), { ...mine, capacity: 1 }, 409],
      [app.as(admin), { ...mine, meetingUrl: "javascript:alert(1)" }, 400],
      [app.as(admin), { ...mine, startsAt: "mañana" }, 400]
    ] as const;
    for (const [user, body, status] of rejected) {
      assert.equal((await user.post("/sessions", body)).status, status, JSON.stringify(body));
    }
    assert.equal((await app.as(admin).post("/sessions", { ...input, userIds: [two.id] })).body.code, "DUPLICATE");

    // Cancelar avisa una sola vez, y ya no se puede usar.
    const cancelled = await Promise.all([1, 2].map(() => app.as(giver).post(`${url}/cancel`)));
    assert.deepEqual(cancelled.map((item) => item.body.status), ["CANCELLED", "CANCELLED"]);
    assert.deepEqual((await titlesOf(one.id)).filter((title) => title.startsWith("Se canceló")), ["Se canceló: Uso de extintores"]);
    assert.equal((await app.as(giver).put(url, input)).body.code, "SESSION_CANCELLED");
    assert.equal((await app.as(giver).post(`${url}/close`)).body.code, "SESSION_CANCELLED");
    const found = await app.as(admin).get(`/sessions?status=CANCELLED&courseId=${course.id}&from=${later(0).toISOString()}`);
    assert.deepEqual(found.body.items.map((row: SessionDetail) => row.title), ["Uso de extintores"]);
  });

  test("nadie da un curso ajeno pasando lista", async () => {
    const [admin, author, giver] = [await app.user({ roles: ["ADMIN"] }), await trainer("Del curso"), await trainer("Sin servicios")];
    const [listed, late, stranger] = (await people(["Citada", "De última hora", "De otro lado"])) as [TestUser, TestUser, TestUser];
    const course = await app.course({ teacherId: author.id });
    const as = app.as(giver);
    const today = later(-1).toISOString();

    // Una lista vacía no le quita el curso a nadie, pero tampoco sirve para meter después a quien sea.
    const empty = (await as.post("/sessions", { title: "Vacía", courseId: course.id, startsAt: today, userIds: [] })).body;
    assert.equal((await as.put(`/sessions/${empty.id}/attendance`, { items: [mark(stranger, true)] })).status, 403);

    // Ni ponerle ese curso a una donde ya se pasó lista con uno propio.
    const own = await app.course({ teacherId: giver.id });
    const input = { title: "Propia", courseId: own.id, startsAt: today, userIds: [stranger.id] };
    const mine = (await as.post("/sessions", input)).body;
    assert.equal((await as.put(`/sessions/${mine.id}/attendance`, { items: [mark(stranger, true)] })).status, 200);
    assert.equal((await as.put(`/sessions/${mine.id}`, { ...input, courseId: course.id, userIds: [] })).status, 403);
    assert.equal(await enrollmentOf(stranger.id, course.id), null);

    // La que le encargaron es de un servicio: de ahí puede llegar cualquiera, y nadie más.
    const service = await app.service();
    await prisma.serviceAssignment.create({ data: { userId: late.id, serviceId: service.id } });
    const entrusted = { title: "Encargada", courseId: course.id, serviceId: service.id, instructorId: giver.id, startsAt: today, userIds: [listed.id] };
    const { id } = (await app.as(admin).post("/sessions", entrusted)).body;
    assert.equal((await as.put(`/sessions/${id}/attendance`, { items: [mark(listed, true), mark(stranger, true)] })).status, 403);
    assert.equal((await as.put(`/sessions/${id}/attendance`, { items: [mark(listed, true), mark(late, true)] })).status, 200);
    assert.equal((await as.post(`/sessions/${id}/close`)).body.status, "DONE");
    assert.equal((await enrollmentOf(late.id, course.id))?.trainedById, giver.id);
  });

  test("nadie cierra una capacitación a nombre de otra persona, salvo quien administra", async () => {
    const [admin, boss, manager] = [await app.user({ roles: ["ADMIN"] }), await app.user({ name: "Alma Jefa", roles: ["ADMIN"] }), await trainer("Del servicio")];
    const [one, two] = (await people(["Una", "Dos"])) as [TestUser, TestUser];
    const service = await app.service({ managerIds: [manager.id] });
    await prisma.serviceAssignment.createMany({ data: [one, two].map((person) => ({ userId: person.id, serviceId: service.id })) });
    const course = await app.course();
    const input = { title: "Rondines", courseId: course.id, serviceId: service.id, startsAt: later(-1).toISOString(), userIds: [one.id] };
    const as = app.as(manager);

    const { id } = (await as.post("/sessions", { ...input, instructorId: boss.id })).body;
    assert.equal((await as.put(`/sessions/${id}/attendance`, { items: [mark(one, true)] })).status, 200);
    const refused = await as.post(`/sessions/${id}/close`);
    assert.deepEqual([refused.status, refused.body.code], [409, "OTHER_INSTRUCTOR"]);
    assert.match(refused.body.error, /La imparte Alma Jefa/);
    assert.equal(await enrollmentOf(one.id, course.id), null);

    // Quien administra captura lo que otra persona dio. Después, tampoco se le suma gente a su nombre.
    assert.equal((await app.as(admin).post(`/sessions/${id}/close`)).body.status, "DONE");
    assert.equal((await enrollmentOf(one.id, course.id))?.trainedById, boss.id);
    assert.equal((await as.put(`/sessions/${id}/attendance`, { items: [mark(two, true)] })).body.code, "OTHER_INSTRUCTOR");

    // Si la dio quien la cierra, la pone a su nombre y firma por sí misma.
    const other = { ...input, title: "Accesos", userIds: [two.id] };
    const second = (await as.post("/sessions", { ...other, instructorId: boss.id })).body.id;
    await as.put(`/sessions/${second}`, { ...other, instructorId: manager.id });
    await as.put(`/sessions/${second}/attendance`, { items: [mark(two, true)] });
    assert.equal((await as.post(`/sessions/${second}/close`)).body.status, "DONE");
    assert.equal((await enrollmentOf(two.id, course.id))?.trainedById, manager.id);
  });

  test("quien imparte la capacitación no va en su propia lista, ni administrando", async () => {
    const both = (name: string) => app.user({ name, roles: ["ADMIN", "STUDENT"] });
    const [lia, noe, guard] = [await both("Lía Soto"), await both("Noé Ruiz"), await app.user({ name: "Una" })];
    const course = await app.course({ title: "Rondines" });
    const input = { title: "Práctica", courseId: course.id, startsAt: later(-1).toISOString(), instructorId: lia.id };
    const as = app.as(lia);

    const refused = await as.post("/sessions", { ...input, userIds: [guard.id, lia.id] });
    assert.deepEqual([refused.status, Object.keys(refused.body.fields)], [400, ["userIds"]]);
    assert.match(refused.body.error, /^Lía Soto imparte esta capacitación y no puede estar también en la lista\./);
    const url = `/sessions/${(await as.post("/sessions", { ...input, userIds: [guard.id, noe.id] })).body.id}`;
    // Tampoco después, ni llegando de última hora, ni si pasa a darla alguien de la lista sin salir de ella.
    for (const { status } of [
      await as.put(url, { ...input, userIds: [guard.id, noe.id, lia.id] }),
      await as.put(`${url}/attendance`, { items: [mark(guard, true), mark(lia, true)] }),
      await as.put(url, { ...input, instructorId: noe.id, userIds: [guard.id, noe.id] })
    ]) {
      assert.equal(status, 400);
    }
    assert.deepEqual(listOf((await as.get(url)).body), { "Noé Ruiz": [null, null], Una: [null, null] });

    // Resulta que la dio Noé, y Lía estaba entre los que la tomaron.
    await as.put(`${url}/attendance`, { items: [mark(guard, true), mark(noe, true)] });
    const swapped = await as.put(url, { ...input, instructorId: noe.id, userIds: [guard.id, lia.id] });
    assert.deepEqual(listOf(swapped.body), { "Lía Soto": [null, null], Una: [true, null] });
    await as.put(`${url}/attendance`, { items: [mark(lia, true)] });
    assert.equal((await as.post(`${url}/close`)).body.status, "DONE");
    assert.equal((await enrollmentOf(lia.id, course.id))?.trainedById, noe.id);
    assert.equal(await enrollmentOf(noe.id, course.id), null);
  });

  test("no se cierra sin pasar lista ni con un curso sin publicar, y no queda nada a medias", async () => {
    const teacher = await trainer("Noé Ruiz");
    const draft = await app.course({ title: "Radio", teacherId: teacher.id, status: "DRAFT" });
    const [one, two] = [await app.user(), await app.user()];
    const as = app.as(teacher);
    const { body } = await as.post("/sessions", { title: "Radio", courseId: draft.id, startsAt: later(-20).toISOString(), userIds: [one.id, two.id] });
    const url = `/sessions/${body.id}`;
    assert.equal((await as.post(`${url}/close`)).body.code, "ATTENDANCE_MISSING");
    await as.put(`${url}/attendance`, { items: [mark(one, true)] });
    assert.equal((await as.post(`${url}/close`)).body.code, "COURSE_NOT_PUBLISHED");
    assert.deepEqual(listOf((await as.get(url)).body)[two.displayName], [null, null]);
    await prisma.course.update({ where: { id: draft.id }, data: { status: "PUBLISHED" } });
    assert.equal((await as.post(`${url}/close`)).body.status, "DONE");
    assert.notEqual((await enrollmentOf(one.id, draft.id))?.trainedAt, null);
  });

  test("la evidencia es privada y una nueva borra la anterior", async () => {
    const teacher = await trainer("Olga Paz");
    const as = app.as(teacher);
    const { body } = await as.post("/sessions", { title: "Accesos", startsAt: later(-3).toISOString(), userIds: [] });
    const url = `/sessions/${body.id}/evidence`;
    const photo = { ...jpg(1600, 1200), name: "IMG_1.jpg" };
    const first = (await as.upload(url, photo)).body.evidence;
    assert.equal(first.title, "Evidencia de Accesos");
    const old = await prisma.asset.findUniqueOrThrow({ where: { id: first.id } });
    assert.equal(old.private, true);
    // El enlace lleva su firma. Sin ella no se abre.
    assert.deepEqual([(await as.get(first.url)).status, (await as.get(first.url.split("?")[0])).status], [200, 410]);

    const word = { name: "lista.docx", type: "application/msword", bytes: Buffer.concat([Buffer.from("PK\u0003\u0004"), Buffer.alloc(50)]) };
    assert.equal((await as.upload(url, word)).status, 415);
    const replaced = await as.upload(url, { name: "lista.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.7 de prueba") });
    assert.equal(replaced.body.evidence.mimeType, "application/pdf");
    assert.equal(await prisma.asset.count({ where: { id: first.id } }), 0);
    assert.equal(existsSync(storagePath(old.storageKey)), false);
  });

  test("la evidencia de otra persona no se quita sin preguntar, y la misma foto no se guarda dos veces", async () => {
    const [teacher, boss] = [await trainer("Rita Sol"), await app.user({ roles: ["ADMIN"] })];
    const { body } = await app.as(teacher).post("/sessions", { title: "Casetas", startsAt: later(-3).toISOString(), userIds: [] });
    const send = (user: TestUser, name: string, over?: string) =>
      app
        .as(user)
        .upload(
          `/sessions/${body.id}/evidence`,
          { name, type: "application/pdf", bytes: Buffer.from(`%PDF-1.7 ${name}`) },
          over === undefined ? {} : { over }
        );
    // Las dos se tomaron cuando no había ninguna. La segunda en llegar pregunta.
    const first = (await send(teacher, "una.pdf", "")).body.evidence;
    const late = await send(boss, "dos.pdf", "");
    assert.deepEqual([late.status, late.body.code], [409, "EVIDENCE_CHANGED"]);
    // Se perdió la respuesta y el teléfono la manda otra vez.
    const again = await send(teacher, "una.pdf", "");
    assert.deepEqual([again.status, again.body.evidence.id], [200, first.id]);
    const changed = await send(boss, "dos.pdf", first.id);
    assert.equal(changed.status, 200);
    assert.notEqual(changed.body.evidence.id, first.id);
    assert.equal(await prisma.asset.count({ where: { id: first.id } }), 0);
    // Una firma, una foto o una evidencia no se renombran.
    assert.equal((await app.as(boss).put(`/assets/${changed.body.evidence.id}`, { title: "Otra" })).status, 400);
  });

  test("asistir no le pide el curso a quien lo adelanta por su cuenta", async () => {
    const teacher = await trainer("Saúl Vega");
    const course = await app.course({ teacherId: teacher.id, requiresSession: true, defaultDueDays: 10 });
    const [ahead, asked] = [await app.user(), await app.user()];
    await app.enroll(ahead.id, course.id, { assignedById: ahead.id });
    const as = app.as(teacher);
    const { body } = await as.post("/sessions", {
      title: "Radio",
      courseId: course.id,
      startsAt: later(-3).toISOString(),
      userIds: [ahead.id, asked.id]
    });
    await as.put(`/sessions/${body.id}/attendance`, { items: [mark(ahead, true), mark(asked, true)] });
    assert.equal((await as.post(`/sessions/${body.id}/close`)).status, 200);
    const [own, theirs] = [await enrollmentOf(ahead.id, course.id), await enrollmentOf(asked.id, course.id)];
    assert.deepEqual([own?.assignedById, own?.expiresAt, own?.trainedAt !== null], [ahead.id, null, true]);
    assert.deepEqual([theirs?.assignedById, theirs?.expiresAt !== null], [teacher.id, true]);
  });

  test("treinta cambios a la vez esperan su turno y ninguno falla", async () => {
    const teacher = await trainer("Pía Lugo");
    const as = app.as(teacher);
    const group = await Promise.all(Array.from({ length: 30 }, () => app.user()));
    const statuses = (answers: Array<{ status: number }>) => [...new Set(answers.map((item) => item.status))];

    // Como recién encendida, que es cuando hay que leer los ajustes para poder avisar.
    forgetSettings();
    const scheduled = await Promise.all(
      group.map((person, index) => as.post("/sessions", { title: `Grupo ${index}`, startsAt: later(3).toISOString(), userIds: [person.id] }))
    );
    assert.deepEqual(statuses(scheduled), [201]);

    // Cada quien se anota en la misma sesión al llegar.
    const { body } = await as.post("/sessions", { title: "Llegada", startsAt: later(-1).toISOString(), userIds: [] });
    const arrived = await Promise.all(group.map((person) => as.put(`/sessions/${body.id}/attendance`, { items: [mark(person, true)] })));
    assert.deepEqual(statuses(arrived), [200]);
    assert.equal((await as.get(`/sessions/${body.id}`)).body.attended, 30);
  });

  test("una sesión de 300 personas se cierra de una vez y su lista sale en PDF", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const course = await app.course({ title: "Primeros auxilios", requiresSession: true, defaultDueDays: 5 });
    const service = await app.service({ name: "Torre Sur", clientName: "Cliente de prueba" });
    const ids = Array.from({ length: 300 }, (_, index) => `grupo-${index}`);
    await prisma.user.createMany({ data: ids.map((id, index) => ({ id, displayName: `Guardia ${index + 1}`, employeeCode: `T-${index + 1}`, email: `${id}@pruebas.local` })) });
    await prisma.userRole.createMany({ data: ids.map((userId) => ({ userId, role: "STUDENT" as const })) });
    // La mitad ya tenía el curso y vio todas sus clases: con la capacitación termina y sale su constancia.
    const half = ids.slice(0, 150);
    await prisma.enrollment.createMany({ data: half.map((userId) => ({ userId, courseId: course.id, dueDays: 5 })) });
    await prisma.lessonProgress.createMany({
      data: half.flatMap((userId) => course.lessonIds.map((lessonId) => ({ userId, lessonId, completedAt: new Date() })))
    });
    const as = app.as(admin);
    const startsAt = later(-2);
    const { body } = await as.post("/sessions", { title: "Primeros auxilios: práctica", courseId: course.id, serviceId: service.id, startsAt: startsAt.toISOString(), userIds: ids });
    await as.put(`/sessions/${body.id}/attendance`, { items: ids.map((userId) => ({ userId, attended: true, practiceOk: null })) });

    const began = Date.now();
    const closed = await as.post(`/sessions/${body.id}/close`);
    const took = Date.now() - began;
    assert.deepEqual([closed.status, closed.body.attended], [200, 300]);
    assert.ok(took < 20_000, `tardó ${took} ms`);
    assert.equal(await prisma.certificate.count({ where: { courseId: course.id } }), 150);
    assert.equal(await prisma.enrollment.count({ where: { courseId: course.id, trainedAt: startsAt } }), 300);

    const pdf = await as.get(`/sessions/${body.id}/sheet.pdf`);
    assert.deepEqual([pdf.status, pdf.headers["content-type"]], [200, "application/pdf"]);
    assert.match(String(pdf.headers["content-disposition"]), /^attachment; filename="Lista de asistencia Primeros auxilios practica \d+ \w+ \d{4}\.pdf"/);
    assert.ok((await PDFDocument.load(pdf.raw)).getPageCount() >= 15);
  });
}
