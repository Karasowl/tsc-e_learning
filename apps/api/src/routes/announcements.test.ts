import assert from "node:assert/strict";
import { test } from "node:test";
import type { AnnouncementItem, AnnouncementRow } from "../contract.js";
import { startApp, type TestUser } from "../test/harness.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const admin = await app.user({ name: "Administración", roles: ["ADMIN"] });
  const teacher = await app.user({ name: "Instructora", roles: ["TEACHER"] });
  const inbox = async (user: TestUser) => (await app.as(user).get("/me/notices")).body;
  const read = async (user: TestUser): Promise<AnnouncementItem[]> => (await app.as(user).get("/me/announcements")).body;
  const row = async (user: TestUser, id: string): Promise<AnnouncementRow | undefined> =>
    (await app.as(user).get("/announcements?pageSize=100")).body.items.find((item: AnnouncementRow) => item.id === id);
  const history = async (id: string) =>
    (await prisma.auditEvent.findMany({ where: { targetId: id }, orderBy: { createdAt: "asc" } })).map((event) => event.summary);

  test("publicar avisa una sola vez a quien le toca, y se sabe cuántos lo leyeron", async () => {
    const course = await app.course({ teacherId: teacher.id, title: "Rondines" });
    const [ana, beto] = [await app.user({ name: "Ana" }), await app.user({ name: "Beto" })];
    const [paused, gone, stranger] = [await app.user(), await app.user({ status: "DISABLED" }), await app.user()];
    await Promise.all([ana, beto, gone].map((person) => app.enroll(person.id, course.id)));
    await app.enroll(paused.id, course.id, { status: "SUSPENDED" });
    await prisma.notificationRule.create({
      data: { eventType: "ANNOUNCEMENT_PUBLISHED", recipients: ["rh@pruebas.local"], subject: "Anuncio" }
    });

    const input = {
      title: "  Cambio de   horario ",
      body: "El turno < 8 horas empieza a las 6.\r\n\r\nLleguen antes.",
      scope: "COURSE",
      courseId: course.id,
      publish: true
    };
    // Antes de publicar se sabe a cuántas personas les va a llegar.
    const reach = await app.as(teacher).get(`/announcements/reach?scope=COURSE&courseId=${course.id}`);
    assert.deepEqual([reach.status, reach.body], [200, { people: 3 }]);
    // Doble toque en Publicar.
    const [first, second] = await Promise.all([1, 2].map(() => app.as(teacher).post("/announcements", input)));
    assert.deepEqual([first!.status, second!.status], [201, 201]);
    assert.equal(first!.body.id, second!.body.id);
    const { id, date, ...published } = first!.body;
    assert.ok(Date.now() - Date.parse(date) < 60_000);
    assert.deepEqual(published, {
      title: "Cambio de horario",
      body: "El turno < 8 horas empieza a las 6.\n\nLleguen antes.",
      authorName: "Instructora",
      scopeLabel: "Rondines",
      scope: "COURSE",
      courseId: course.id,
      serviceId: null,
      published: true,
      reached: 3,
      read: 0,
      canEdit: true
    });

    const { items, unread } = await inbox(ana);
    assert.equal(unread, 1);
    assert.deepEqual([items[0].kind, items[0].title, items[0].href], ["ANNOUNCEMENT", "Cambio de horario", `/avisos?anuncio=${id}`]);
    assert.equal(items[0].body, "El turno < 8 horas empieza a las 6. Lleguen antes.");
    assert.equal((await read(ana))[0]?.body, published.body);
    for (const person of [paused, stranger]) {
      assert.equal((await inbox(person)).total, 0);
      assert.deepEqual(await read(person), []);
    }
    assert.equal(await prisma.notification.count({ where: { userId: gone.id } }), 0);
    assert.equal(await prisma.notification.count({ where: { linkId: id, pushAt: null } }), 0);

    await app.as(ana).post("/me/notices/read", { ids: [items[0].id] });
    const seen = await row(admin, id);
    assert.deepEqual([seen?.reached, seen?.read], [3, 1]);
    // Los de un solo curso, para enseñarlos en su editor.
    const others = await app.course({ teacherId: teacher.id });
    const about = async (courseId: string) => (await app.as(teacher).get(`/announcements?courseId=${courseId}`)).body;
    assert.deepEqual([(await about(course.id)).total, (await about(course.id)).items[0].id], [1, id]);
    assert.equal((await about(others.id)).total, 0);

    const copies = await prisma.notificationLog.findMany({ where: { eventType: "ANNOUNCEMENT_PUBLISHED" } });
    assert.deepEqual(copies.map((copy) => [copy.status, copy.sentTo]), [["PENDING", ["rh@pruebas.local"]]]);
    assert.deepEqual(await history(id), ['Publicó un anuncio para el curso Rondines, que le llegó a 3 personas: "Cambio de horario".']);
  });

  test("un borrador no avisa, publicarlo dos veces avisa una, y corregirlo no vuelve a sonar", async () => {
    const guard = await app.user();
    const other = await app.user({ roles: ["ADMIN"] });
    const base = { title: "Simulacro", body: "El viernes a las 10.", scope: "GLOBAL" };
    const draft = await app.as(admin).post("/announcements", { ...base, publish: false });
    assert.deepEqual([draft.body.published, draft.body.reached], [false, 0]);
    const url = `/announcements/${draft.body.id}`;
    assert.equal((await inbox(guard)).total, 0);
    assert.deepEqual(await read(guard), []);

    // El borrador sí puede cambiar de destinatarios.
    const service = await app.service({ name: "Planta Norte" });
    const moved = await app.as(admin).put(url, { ...base, scope: "SERVICE", serviceId: service.id, publish: false });
    assert.deepEqual([moved.status, moved.body.scopeLabel, moved.body.published], [200, "Planta Norte", false]);

    const publish = { ...base, publish: true };
    const both = await Promise.all([admin, other].map((user) => app.as(user).put(url, publish)));
    assert.deepEqual(both.map((response) => [response.status, response.body.published]), [[200, true], [200, true]]);
    const active = await prisma.user.count({ where: { status: "ACTIVE" } });
    assert.equal((await row(admin, draft.body.id))?.reached, active);
    assert.equal((await inbox(guard)).total, 1);

    await app.as(guard).post("/me/notices/read");
    const stored = () => prisma.notification.findFirstOrThrow({ where: { userId: guard.id } });
    const before = await stored();
    const fixed = await app.as(admin).put(url, { ...publish, title: "Simulacro de sismo", body: "El viernes a las 11." });
    assert.deepEqual([fixed.status, fixed.body.reached, fixed.body.title], [200, active, "Simulacro de sismo"]);
    assert.deepEqual(await stored(), { ...before, title: "Simulacro de sismo", body: "El viernes a las 11." });
    assert.equal((await read(guard))[0]?.body, "El viernes a las 11.");

    for (const change of [{ ...publish, scope: "SERVICE", serviceId: service.id }, { ...publish, publish: false }]) {
      const refused = await app.as(admin).put(url, change);
      assert.deepEqual([refused.status, refused.body.code], [409, "ALREADY_PUBLISHED"]);
    }
    assert.match((await app.as(admin).put(url, { ...publish, scope: "SERVICE", serviceId: service.id })).body.error, /publica otro/);

    const removed = await Promise.all([admin, other, admin].map((user) => app.as(user).delete(url)));
    assert.deepEqual(removed.map((response) => response.body), [{ ok: true }, { ok: true }, { ok: true }]);
    assert.equal((await inbox(guard)).total, 0);
    assert.deepEqual(await read(guard), []);
    assert.equal((await app.as(admin).put(url, publish)).status, 404);
    assert.deepEqual(await history(draft.body.id), [
      'Guardó el borrador de un anuncio para todos: "Simulacro".',
      'Cambió el borrador "Simulacro": a quién va, de todos a el servicio Planta Norte.',
      `Publicó un anuncio para todos, que le llegó a ${active} personas: "Simulacro".`,
      'Cambió el anuncio "Simulacro": el título, ahora "Simulacro de sismo" y el texto.',
      `Borró el anuncio "Simulacro de sismo", que le había llegado a ${active} personas.`
    ]);
  });

  test("un instructor publica a su gente y solo toca lo suyo", async () => {
    const rival = await app.user({ name: "Otro instructor", roles: ["TEACHER"] });
    const [mine, theirs] = [await app.course({ teacherId: teacher.id }), await app.course({ teacherId: rival.id })];
    const [guarded, foreign] = [await app.service({ managerIds: [teacher.id], name: "Torre Sur" }), await app.service()];
    const [here, left] = [await app.user(), await app.user()];
    await prisma.serviceAssignment.create({ data: { serviceId: guarded.id, userId: here.id } });
    await prisma.serviceAssignment.create({ data: { serviceId: guarded.id, userId: left.id, endedAt: new Date() } });
    const send = (user: TestUser, target: object, publish = true) =>
      app.as(user).post("/announcements", { title: "Aviso", body: "Texto", publish, ...target });

    assert.equal((await send(teacher, { scope: "GLOBAL" })).status, 403);
    assert.equal((await send(teacher, { scope: "COURSE", courseId: theirs.id })).status, 404);
    assert.equal((await send(teacher, { scope: "SERVICE", serviceId: foreign.id })).status, 404);
    assert.equal((await send(teacher, { scope: "COURSE" })).body.fields.courseId, "Elige un curso.");
    assert.equal((await send(teacher, { scope: "SERVICE" })).body.fields.serviceId, "Elige un servicio.");
    assert.equal((await send(here, { scope: "COURSE", courseId: mine.id })).status, 403);

    // Preguntar a cuántos les llegaría obedece las mismas reglas que publicar.
    const reach = (user: TestUser, query: string) => app.as(user).get(`/announcements/reach?${query}`);
    assert.equal((await reach(teacher, "scope=GLOBAL")).status, 403);
    assert.equal((await reach(teacher, `scope=SERVICE&serviceId=${foreign.id}`)).status, 404);
    assert.equal((await reach(teacher, "scope=SERVICE")).body.fields.serviceId, "Elige un servicio.");
    assert.equal((await reach(here, "scope=GLOBAL")).status, 403);
    assert.deepEqual((await reach(teacher, `scope=SERVICE&serviceId=${guarded.id}`)).body, { people: 2 });
    assert.deepEqual((await reach(admin, "scope=GLOBAL")).body, { people: await prisma.user.count({ where: { status: "ACTIVE" } }) });

    const sent = await send(teacher, { scope: "SERVICE", serviceId: guarded.id });
    assert.deepEqual([sent.status, sent.body.scopeLabel, sent.body.reached], [201, "Torre Sur", 2]);
    assert.equal((await inbox(here)).total, 1);
    assert.equal((await inbox(left)).total, 0);
    // Cambia de servicio, y lo que ya le llegó lo sigue leyendo completo.
    await prisma.serviceAssignment.updateMany({ where: { userId: here.id }, data: { endedAt: new Date() } });
    assert.deepEqual((await read(here)).map((item) => item.body), ["Texto"]);
    assert.deepEqual(await read(left), []);

    // El otro instructor ni lo ve. Del que puso la administración, el mío solo ve que existe.
    const text = { title: "Cambiado", body: "Otro", scope: "SERVICE", serviceId: guarded.id, publish: true };
    assert.equal(await row(rival, sent.body.id), undefined);
    assert.equal((await app.as(rival).put(`/announcements/${sent.body.id}`, text)).status, 404);
    assert.equal((await app.as(rival).delete(`/announcements/${sent.body.id}`)).status, 404);
    const official = (await send(admin, { scope: "COURSE", courseId: mine.id })).body;
    assert.equal((await row(teacher, official.id))?.canEdit, false);
    assert.equal((await app.as(teacher).put(`/announcements/${official.id}`, text)).status, 403);
    assert.equal((await app.as(teacher).delete(`/announcements/${official.id}`)).status, 403);
    const draft = (await send(admin, { scope: "COURSE", courseId: mine.id }, false)).body;
    assert.equal(await row(teacher, draft.id), undefined);
    assert.equal(await prisma.announcement.count({ where: { id: { in: [sent.body.id, official.id, draft.id] } } }), 3);
    assert.equal((await app.as(teacher).delete(`/announcements/${sent.body.id}`)).status, 200);
  });
}
