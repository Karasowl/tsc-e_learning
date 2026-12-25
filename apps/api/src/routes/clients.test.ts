import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const statusOf = async (userId: string, courseId: string) =>
    (await prisma.enrollment.findUnique({ where: { userId_courseId: { userId, courseId } } }))?.status;
  const lastEvent = (targetId: string) =>
    prisma.auditEvent.findFirstOrThrow({ where: { targetId }, orderBy: { createdAt: "desc" } });

  test("un cliente se da de alta, se corrige sin perder lo que no se mandó y se elimina si no tiene historia", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const created = await app.as(admin).post("/clients", {
      name: "  Bodegas Norte ",
      contactName: "Lucía Robles",
      contactEmail: "lucia@bodegas.ejemplo",
      notes: ""
    });
    assert.equal(created.status, 201);
    const { id } = created.body;
    assert.deepEqual(
      [created.body.name, created.body.contactPhone, created.body.notes, created.body.services, created.body.compliance.light],
      ["Bodegas Norte", null, null, 0, "NONE"]
    );
    assert.deepEqual([created.body.serviceList, created.body.reports], [[], []]);

    // Repetir el alta no crea otro, aunque cambien los acentos o las mayúsculas.
    const twice = await Promise.all([
      app.as(admin).post("/clients", { name: "Mina Álamos" }),
      app.as(admin).post("/clients", { name: "mina alamos" })
    ]);
    assert.deepEqual(twice.map((item) => item.status).sort(), [201, 409]);
    const repeated = twice.find((item) => item.status === 409)!;
    assert.deepEqual([repeated.body.code, Object.keys(repeated.body.fields)], ["DUPLICATE", ["name"]]);

    const fixed = await app.as(admin).put(`/clients/${id}`, { name: "Bodegas Norte", contactPhone: "55 1234 5678" });
    assert.deepEqual([fixed.body.contactPhone, fixed.body.contactName], ["55 1234 5678", "Lucía Robles"]);
    assert.equal((await lastEvent(id)).summary, "Corrigió los datos de Bodegas Norte. Teléfono: antes vacío, ahora 55 1234 5678.");

    const wrong = await app.as(admin).put(`/clients/${id}`, { name: "Mina Alamos", contactEmail: "nada" });
    assert.deepEqual([wrong.status, Object.keys(wrong.body.fields)], [400, ["contactEmail"]]);
    assert.equal((await app.as(admin).put(`/clients/${id}`, { name: "Mina Alamos" })).status, 409);

    const found = await app.as(admin).get("/clients?search=robles%20bodegas");
    assert.deepEqual(found.body.map((item: { name: string }) => item.name), ["Bodegas Norte"]);

    assert.equal((await app.as(admin).delete(`/clients/${id}`)).status, 200);
    assert.equal((await app.as(admin).delete(`/clients/${id}`)).status, 404);

    const service = await app.service({ clientName: "Plaza Central" });
    const kept = await app.as(admin).delete(`/clients/${service.clientId}`);
    assert.equal(kept.status, 409);
    assert.match(kept.body.error, /^Plaza Central tiene 1 servicio\. Archívalo/);
  });

  test("archivar un cliente archiva sus servicios y deja de pedir sus cursos, y activarlo devuelve lo mismo", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const [guard, other] = await Promise.all([app.user(), app.user()]);
    const [asked, done] = await Promise.all([app.course(), app.course()]);
    const { clientId, id: gate } = await app.service({ clientName: "Torre Azul", name: "Acceso", courseIds: [asked.id, done.id] });
    const closed = await prisma.service.create({ data: { clientId, name: "Estacionamiento", status: "ARCHIVED" } });
    await prisma.serviceCourse.create({ data: { serviceId: closed.id, courseId: asked.id } });
    await prisma.serviceAssignment.create({ data: { userId: other.id, serviceId: closed.id } });
    await app.as(admin).post(`/services/${gate}/people`, { userIds: [guard.id] });
    await prisma.enrollment.updateMany({
      where: { userId: guard.id, courseId: done.id },
      data: { status: "COMPLETED", progressPercent: 100, completedAt: new Date(), accreditedAt: new Date() }
    });

    const row = (await app.as(admin).get("/clients?search=torre%20azul")).body[0];
    assert.deepEqual([row.services, row.people, row.compliance.percent], [1, 1, 50]);

    assert.equal((await app.as(admin).put(`/clients/${clientId}/status`, { status: "ARCHIVED" })).status, 200);
    assert.equal((await prisma.service.findUniqueOrThrow({ where: { id: gate } })).status, "ARCHIVED");
    assert.equal(await statusOf(guard.id, asked.id), "SUSPENDED");
    assert.equal(await statusOf(guard.id, done.id), "COMPLETED");
    assert.equal(await prisma.serviceAssignment.count({ where: { serviceId: gate, endedAt: null } }), 1);
    const event = await lastEvent(clientId);
    assert.equal(event.summary, "Archivó al cliente Torre Azul y su servicio Acceso.");
    assert.deepEqual(event.metadata, { userIds: [guard.id], archivedServices: [gate] });

    // Un servicio no regresa solo mientras su cliente siga archivado.
    const alone = await app.as(admin).put(`/services/${gate}/status`, { status: "ACTIVE" });
    assert.deepEqual([alone.status, alone.body.code], [409, "CLIENT_ARCHIVED"]);
    const duplicate = await app.as(admin).post("/clients", { name: "torre azul" });
    assert.match(duplicate.body.error, /archivado\. Actívalo/);

    // Repetir no anota nada ni cambia nada.
    await app.as(admin).put(`/clients/${clientId}/status`, { status: "ARCHIVED" });
    assert.equal((await lastEvent(clientId)).id, event.id);

    await app.as(admin).put(`/clients/${clientId}/status`, { status: "ACTIVE" });
    const detail = (await app.as(admin).get(`/clients/${clientId}`)).body;
    assert.deepEqual(
      detail.serviceList.map((item: { name: string; status: string }) => [item.name, item.status]),
      [["Acceso", "ACTIVE"], ["Estacionamiento", "ARCHIVED"]]
    );
    assert.equal(await statusOf(guard.id, asked.id), "ACTIVE");
    // El que ya estaba archivado no regresa con él, así que a su gente no se le pide nada.
    assert.equal(await statusOf(other.id, asked.id), undefined);
  });

  test("el último reporte de un cliente es el que se le mandó, no el que se guardó", async () => {
    const admin = await app.user({ roles: ["ADMIN"], permissions: ["CLIENTS_MANAGE", "CLIENT_REPORTS"] });
    const { clientId } = await app.service({ clientName: "Museo del Agua" });
    const last = async () => (await app.as(admin).get(`/clients/${clientId}`)).body.lastReportAt as string | null;
    const report = { periodFrom: new Date(), periodTo: new Date(), options: {}, data: {}, clientId };
    await prisma.clientReport.createMany({
      data: [
        { ...report, title: "Octubre", sentAt: new Date("2026-11-03T17:00:00Z"), sentVia: "Correo" },
        { ...report, title: "Septiembre", sentAt: new Date("2026-10-02T17:00:00Z"), sentVia: "Correo" },
        { ...report, title: "Noviembre" }
      ]
    });
    assert.equal(await last(), "2026-11-03T17:00:00.000Z");
    const row = (await app.as(admin).get("/clients?search=museo%20del%20agua")).body[0];
    assert.equal(row.lastReportAt, "2026-11-03T17:00:00.000Z");
    await prisma.clientReport.deleteMany({ where: { clientId, sentAt: { not: null } } });
    assert.equal(await last(), null);
  });

  test("un instructor que hace reportes solo ve a los clientes de sus servicios, y con sus números", async () => {
    const teacher = await app.user({ roles: ["TEACHER"], permissions: ["CLIENT_REPORTS"] });
    const course = await app.course();
    const mine = await app.service({ clientName: "Hospital Sur", name: "Urgencias", managerIds: [teacher.id], courseIds: [course.id] });
    const foreign = await prisma.service.create({ data: { clientId: mine.clientId, name: "Farmacia" } });
    const elsewhere = await app.service({ clientName: "Banco Oriente" });
    const [a, b, c] = await Promise.all([app.user(), app.user(), app.user()]);
    await prisma.serviceAssignment.createMany({
      data: [
        { userId: a.id, serviceId: mine.id },
        { userId: b.id, serviceId: foreign.id },
        { userId: c.id, serviceId: foreign.id }
      ]
    });
    const report = { periodFrom: new Date(), periodTo: new Date(), options: {}, data: {}, clientId: mine.clientId };
    await prisma.clientReport.createMany({
      data: [
        { ...report, title: "De Urgencias", serviceId: mine.id },
        { ...report, title: "De Farmacia", serviceId: foreign.id },
        { ...report, title: "De cuando llevaba Farmacia", serviceId: foreign.id, createdById: teacher.id },
        { ...report, title: "Hecho por mí", createdById: teacher.id }
      ]
    });

    const list = (await app.as(teacher).get("/clients")).body;
    assert.deepEqual(
      list.map((item: { name: string; services: number; people: number }) => [item.name, item.services, item.people]),
      [["Hospital Sur", 1, 1]]
    );
    const detail = (await app.as(teacher).get(`/clients/${mine.clientId}`)).body;
    assert.deepEqual(detail.serviceList.map((item: { name: string }) => item.name), ["Urgencias"]);
    const titles = (reports: Array<{ title: string }>) => reports.map((item) => item.title).sort();
    assert.deepEqual(titles(detail.reports), ["De Urgencias", "Hecho por mí"]);
    // Salen los mismos que en la pantalla de reportes: ninguno se queda sin poder abrir.
    const { body: page } = await app.as(teacher).get(`/client-reports?clientId=${mine.clientId}`);
    assert.deepEqual(titles(page.items), titles(detail.reports));
    assert.equal((await app.as(teacher).get(`/clients/${elsewhere.clientId}`)).status, 404);
    assert.equal((await app.as(teacher).put(`/clients/${mine.clientId}`, { name: "Otro" })).status, 403);
    assert.equal((await app.as(teacher).put(`/clients/${mine.clientId}/status`, { status: "ARCHIVED" })).status, 403);
  });
}
