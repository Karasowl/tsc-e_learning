import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const root = await app.user({ roles: ["SUPERADMIN"] });
  const admin = await app.user({ roles: ["ADMIN"] });
  const teacher = await app.user({ roles: ["TEACHER"] });
  const guard = await app.user();
  const put = (section: string, body: unknown, who = root) => app.as(who).put(`/settings/${section}`, body);
  const log = () =>
    prisma.auditEvent.findMany({
      where: { action: "SETTINGS_CHANGED" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { summary: true, targetId: true }
    });

  test("el personal lee los ajustes y solo el superadministrador los cambia", async () => {
    const { body: before, status } = await app.as(teacher).get("/settings");
    assert.deepEqual([status, before.exam.passingPercent, before.light], [200, 80, { green: 90, yellow: 86 }]);
    assert.equal((await app.as(guard).get("/settings")).status, 403);
    assert.equal((await put("exam", before.exam, admin)).status, 403);
    assert.equal((await put("no-existe", {})).status, 404);

    const saved = await put("exam", { ...before.exam, passingPercent: 85, lockOnFail: false });
    assert.equal(saved.status, 200);
    assert.deepEqual([saved.body.exam.passingPercent, saved.body.exam.maxAttempts, saved.body.light.green], [85, 3, 90]);
    assert.deepEqual((await app.as(admin).get("/settings")).body, saved.body);
    // Guardar lo mismo no se anota.
    assert.equal((await put("exam", saved.body.exam)).status, 200);
    assert.deepEqual(await log(), [
      {
        summary: "Cambió los valores con los que nace un examen. Calificación mínima: antes 80, ahora 85. Se cierra al reprobar: antes sí, ahora no.",
        targetId: "exam"
      }
    ]);
  });

  test("un ajuste mal llenado no se guarda, y uno incompleto no regresa a su valor de fábrica", async () => {
    const fields = async (section: string, body: unknown) => {
      const answer = await put(section, body);
      assert.equal(answer.status, 400, JSON.stringify(answer.body));
      return answer.body.fields;
    };
    const events = (await log()).length;
    assert.deepEqual(await fields("exam", { passingPercent: 90 }), {
      timeLimitMin: "Falta este dato.",
      maxAttempts: "Falta este dato.",
      lockOnFail: "Falta este dato."
    });
    assert.ok((await fields("light", { green: 80, yellow: 85 })).yellow);
    assert.ok((await fields("deadlines", { defaultDueDays: 0, remindDaysBefore: [1] })).defaultDueDays);
    assert.ok((await fields("support", { name: " ", whatsapp: "", email: "" })).name);
    assert.ok((await fields("support", { name: "Ayuda", whatsapp: "123", email: "" })).whatsapp);
    assert.ok((await fields("support", { name: "Ayuda", whatsapp: "", email: "no es correo" })).email);
    assert.equal((await put("light", undefined)).status, 400);
    assert.equal((await log()).length, events);
  });

  test("el contacto de ayuda se guarda limpio y se puede dejar vacío", async () => {
    const saved = await put("support", { name: "Mesa de ayuda", whatsapp: "+52 1 55 6000 0001", email: " Ayuda@Pruebas.local " });
    assert.deepEqual(saved.body.support, { name: "Mesa de ayuda", whatsapp: "5560000001", email: "ayuda@pruebas.local" });
    const cleared = await put("support", { name: "Mesa de ayuda", whatsapp: "", email: "" });
    assert.deepEqual(cleared.body.support, { name: "Mesa de ayuda", whatsapp: "", email: "" });
    assert.equal(
      (await log()).at(-1)!.summary,
      "Cambió el contacto de ayuda. WhatsApp: antes 5560000001, ahora vacío. Correo: antes ayuda@pruebas.local, ahora vacío."
    );
  });

  test("el estado de la plataforma es solo del superadministrador", async () => {
    assert.equal((await app.as(admin).get("/settings/status")).status, 403);
    const { body } = await app.as(root).get("/settings/status");
    assert.deepEqual([body.people, body.email.ready, body.push.devices], [{ active: 4, invited: 0, disabled: 0 }, false, 0]);
  });
}
