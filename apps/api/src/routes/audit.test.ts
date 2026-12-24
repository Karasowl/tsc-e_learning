import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import type { AuditOptions, AuditRow, Page } from "../contract.js";
import { AUDIT_ACTIONS, auditAboutPerson } from "../lib/audit.js";
import { startApp } from "../test/harness.js";

const app = await startApp();
if (app) {
  const { prisma } = app;

  test("la bitácora se busca, se filtra y se recorre completa", async () => {
    const admin = await app.user({ name: "Ángel Núñez", roles: ["ADMIN"] });
    const other = await app.user({ name: "Rosa Ibarra", roles: ["ADMIN"] });
    const guard = await app.user({ name: "Luis Peña" });
    const course = await app.course({ title: "Bitácora" });
    const event = (summary: string, createdAt: string, extra: Partial<Prisma.AuditEventUncheckedCreateInput> = {}) =>
      prisma.auditEvent.create({
        data: { action: "ENROLLMENT_GRANTED", summary, createdAt: new Date(createdAt), actorId: admin.id, ...extra }
      });

    // 1 de diciembre a las 11:30 de la noche en México: en Londres ya es 2.
    await event("Asignó Bitácora a Luis Peña", "2026-12-02T05:30:00.000Z", { targetType: "user", targetId: guard.id });
    await event("Asignó Bitácora a 3 personas", "2026-12-03T18:00:00.000Z", { metadata: { userIds: [guard.id, other.id] } });
    await event("Cambió el curso 100% remoto", "2026-12-04T18:00:00.000Z", {
      action: "COURSE_UPDATED",
      targetType: "course",
      targetId: course.id,
      actorId: other.id
    });
    await event("Cierre automático", "2026-12-05T18:00:00.000Z", { action: "ACCION_DE_ANTES", actorId: null });

    const find = async (query = "") => {
      const response = await app.as(admin).get(`/audit${query}`);
      assert.equal(response.status, 200, JSON.stringify(response.body));
      return response.body as Page<AuditRow>;
    };
    const summaries = async (query: string) => (await find(query)).items.map((row) => row.summary);

    const all = await find();
    assert.equal(all.total, 4);
    assert.deepEqual(all.items[0], {
      id: all.items[0]!.id,
      date: "2026-12-05T18:00:00.000Z",
      actorName: null,
      action: "ACCION_DE_ANTES",
      actionLabel: "Otro cambio",
      summary: "Cierre automático",
      targetType: null,
      targetId: null
    });

    // Lo que guardaron las versiones anteriores se lee igual que lo de hoy.
    assert.deepEqual(all.items.map((row) => row.targetType), [null, "COURSE", null, "USER"]);

    // En lo que pasó, en quién lo hizo y en los dos a la vez, sin acentos.
    assert.deepEqual(await summaries("?search=pena"), ["Asignó Bitácora a Luis Peña"]);
    assert.equal((await find("?search=NUNEZ")).total, 2);
    assert.deepEqual(await summaries("?search=nunez%203"), ["Asignó Bitácora a 3 personas"]);
    // Un signo de porcentaje se busca tal cual, no vale por cualquier cosa.
    assert.deepEqual(await summaries("?search=100%25"), ["Cambió el curso 100% remoto"]);
    assert.equal((await find("?search=%25%25")).total, 0);

    assert.equal((await find(`?actorId=${other.id}`)).total, 1);
    assert.equal((await find("?action=ENROLLMENT_GRANTED")).total, 2);
    assert.deepEqual(await summaries(`?targetId=${course.id}`), ["Cambió el curso 100% remoto"]);

    // Lo que le pasó a una persona es lo mismo que enseña su expediente.
    const history = await prisma.auditEvent.findMany({
      where: auditAboutPerson(guard.id),
      orderBy: { createdAt: "desc" },
      select: { summary: true }
    });
    assert.equal(history.length, 2);
    assert.deepEqual(await summaries(`?targetId=${guard.id}`), history.map((row) => row.summary));

    // El día es el de México y el del final cuenta completo.
    assert.deepEqual(await summaries("?from=2026-12-01&to=2026-12-01"), ["Asignó Bitácora a Luis Peña"]);
    assert.equal((await find("?from=2026-12-02&to=2026-12-04")).total, 2);
    assert.equal((await app.as(admin).get("/audit?from=2026-12-04&to=2026-12-02")).status, 400);
  });

  test("lo que no tiene pantalla propia abre a la persona o el curso, si es uno solo", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const [one, two] = [await app.user({ name: "Inés Robles" }), await app.user({ name: "Iván Robles" })];
    const course = await app.course({ title: "Rondines" });
    const targets = async (metadata: Prisma.InputJsonValue | undefined, targetType: string | null = "ENROLLMENT") => {
      const { id } = await prisma.auditEvent.create({
        data: { action: "ENROLLMENT_BULK_UPDATED", summary: "Robles", actorId: admin.id, targetType, ...(metadata === undefined ? {} : { metadata }) }
      });
      const { body } = await app.as(admin).get("/audit?search=robles&pageSize=100");
      const row = (body as Page<AuditRow>).items.find((item) => item.id === id)!;
      return [row.targetType, row.targetId];
    };
    assert.deepEqual(await targets({ userIds: [one.id], courseIds: [course.id] }), ["USER", one.id]);
    assert.deepEqual(await targets({ userIds: [one.id, two.id], courseIds: [course.id] }), ["COURSE", course.id]);
    assert.deepEqual(await targets({ userIds: [one.id, two.id], courseIds: [course.id, "otro"] }), ["ENROLLMENT", null]);
    // Varias constancias de la misma persona, y lo que se anotó sin decir de quién.
    assert.deepEqual(await targets({ userIds: [two.id], certificateIds: ["a", "b"] }, null), ["USER", two.id]);
    assert.deepEqual(await targets({ userIds: "algo raro" }, null), [null, null]);
    assert.deepEqual(await targets(undefined), ["ENROLLMENT", null]);
    await prisma.auditEvent.deleteMany({ where: { summary: "Robles" } });
  });

  test("con muchos registros del mismo instante, las páginas no repiten ni se saltan ninguno", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const createdAt = new Date("2026-10-01T18:00:00.000Z");
    await prisma.auditEvent.createMany({
      data: Array.from({ length: 250 }, (_, index) => ({ action: "SETTINGS_CHANGED", summary: `Ajuste ${index}`, createdAt }))
    });
    const seen = new Set<string>();
    for (let page = 1; page <= 3; page += 1) {
      const { body } = await app.as(admin).get(`/audit?action=SETTINGS_CHANGED&pageSize=100&page=${page}`);
      assert.equal(body.total, 250);
      body.items.forEach((row: AuditRow) => seen.add(row.id));
    }
    assert.equal(seen.size, 250);
  });

  test("para filtrar solo ofrece lo que sí hay, y ningún nombre se repite", async () => {
    // Zoe solo ha activado su cuenta: todavía no le cambia nada a nadie.
    const viewer = await app.user({ name: "Zoe Lara", roles: ["ADMIN"] });
    await prisma.auditEvent.create({
      data: { action: "USER_INVITE_ACTIVATED", summary: "Zoe Lara activó su cuenta", actorId: viewer.id, targetType: "USER", targetId: viewer.id }
    });
    const { status, body } = await app.as(viewer).get("/audit/options");
    assert.equal(status, 200, JSON.stringify(body));
    const { actions, actors } = body as AuditOptions;
    assert.deepEqual(actions, [
      { action: "SETTINGS_CHANGED", label: "Ajustes" },
      { action: "ENROLLMENT_GRANTED", label: "Asignación" },
      { action: "USER_INVITE_ACTIVATED", label: "Cuenta activada" },
      { action: "COURSE_UPDATED", label: "Curso modificado" }
    ]);
    assert.deepEqual(actors.map((actor) => actor.name), ["Ángel Núñez", "Rosa Ibarra"]);

    const labels = Object.values(AUDIT_ACTIONS);
    assert.deepEqual(labels.filter((label, index) => labels.indexOf(label) !== index), []);
  });

  test("solo la ve quien tiene el permiso", async () => {
    const limited = await app.user({ roles: ["ADMIN"], permissions: ["PEOPLE_VIEW"] });
    const teacher = await app.user({ roles: ["TEACHER"] });
    assert.equal((await app.as(limited).get("/audit")).status, 403);
    assert.equal((await app.as(teacher).get("/audit")).status, 403);
  });
}
