import assert from "node:assert/strict";
import { test } from "node:test";
import type { EmailLogRow, EmailRule } from "../contract.js";
import { setConfig } from "../lib/config.js";
import { queueStaffEmail } from "../lib/events.js";
import { fakeMail } from "../test/fake-mail.js";
import { startApp } from "../test/harness.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const mail = await fakeMail();
  const admin = app.as(await app.user({ name: "Administración", roles: ["ADMIN"] }));

  test("las reglas dicen quién de TSC recibe copia, sin repetirse y con rastro", async () => {
    const teacher = app.as(await app.user({ roles: ["TEACHER"] }));
    for (const response of [await teacher.get("/email-rules"), await teacher.post("/email-rules"), await teacher.get("/email-log")]) {
      assert.equal(response.status, 403);
    }

    const input = { event: "QUIZ_FAILED", recipients: [" RH@Pruebas.local ", "rh@pruebas.local", "gerencia@pruebas.local"], enabled: true };
    const twice = await Promise.all([1, 2].map(() => admin.post("/email-rules", input)));
    assert.deepEqual(twice.map((response) => response.status), [201, 201]);
    assert.equal(twice[0]!.body.id, twice[1]!.body.id);
    const { id, ...rule }: EmailRule = twice[0]!.body;
    assert.deepEqual(rule, {
      event: "QUIZ_FAILED",
      eventLabel: "Examen reprobado",
      recipients: ["rh@pruebas.local", "gerencia@pruebas.local"],
      enabled: true
    });

    const many = Array.from({ length: 21 }, (_, index) => `persona${index}@pruebas.local`);
    const wrong = [
      [{ ...input, recipients: [] }, { recipients: "Escribe al menos un correo." }],
      [{ ...input, recipients: many }, { recipients: "Son 20 correos como máximo." }],
      [{ ...input, recipients: ["rh@pruebas.local", "gerencia"] }, { "recipients.1": "Escribe un correo válido, por ejemplo nombre@empresa.com." }],
      [{ ...input, event: "OTRO" }, { event: "Elige una de las opciones." }]
    ] as const;
    for (const [body, fields] of wrong) {
      const response = await admin.post("/email-rules", body);
      assert.deepEqual([response.status, response.body.fields], [400, fields]);
    }

    const off = await admin.put(`/email-rules/${id}`, { ...input, recipients: ["rh@pruebas.local"], enabled: false });
    assert.deepEqual([off.status, off.body.enabled, off.body.recipients], [200, false, ["rh@pruebas.local"]]);
    await admin.put(`/email-rules/${id}`, { ...input, recipients: ["rh@pruebas.local"], enabled: false });
    assert.deepEqual((await admin.get("/email-rules")).body, [off.body]);
    assert.equal((await admin.put("/email-rules/no-existe", input)).status, 404);

    const removed = await Promise.all([1, 2].map(() => admin.delete(`/email-rules/${id}`)));
    assert.deepEqual(removed.map((response) => response.body), [{ ok: true }, { ok: true }]);
    assert.deepEqual((await admin.get("/email-rules")).body, []);

    const history = await prisma.auditEvent.findMany({ where: { targetId: id }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(history.map((event) => event.summary), [
      "Creó la regla de correo: Examen reprobado a rh@pruebas.local y gerencia@pruebas.local, encendida.",
      "Cambió una regla de correo. Antes: Examen reprobado a rh@pruebas.local y gerencia@pruebas.local, encendida. Ahora: Examen reprobado a rh@pruebas.local, apagada.",
      "Borró la regla de correo: Examen reprobado a rh@pruebas.local, apagada."
    ]);
  });

  test("el registro dice qué salió, a quién y por qué no, y se puede volver a mandar", async () => {
    const ana = await app.user({ name: "Ana", email: null, employeeCode: "E-100" });
    const rule = (await admin.post("/email-rules", { event: "QUIZ_FAILED", recipients: ["rh-mal@pruebas.local"], enabled: true })).body;
    const facts = { personName: "Ana", quizTitle: "Final", courseTitle: "Rondines", scorePercent: 60, passingScorePercent: 80, weakTopics: [], locked: false };
    await queueStaffEmail(prisma, { eventType: "QUIZ_FAILED", userId: ana.id, courseId: null, payload: facts });
    const staff = await prisma.notificationLog.findFirstOrThrow({ where: { eventType: "QUIZ_FAILED" } });
    const own = await prisma.notificationLog.create({
      data: { eventType: "EXAM_RELEASED", userId: ana.id, payload: { ...facts, audience: "PERSON" }, sentTo: [], status: "SKIPPED", createdAt: new Date(staff.createdAt.getTime() + 1000) }
    });
    await prisma.notificationLog.create({
      data: { eventType: "ANNOUNCEMENT_PUBLISHED", payload: { announcementTitle: "Viejo", error: "535 cuenta-secreta" }, sentTo: ["rh@pruebas.local"], status: "FAILED", createdAt: new Date(2026, 5, 1) }
    });

    const page = await admin.get("/email-log?pageSize=2");
    assert.deepEqual([page.body.total, page.body.items.length], [3, 2]);
    assert.deepEqual(page.body.counts, { PENDING: 1, SENT: 0, FAILED: 1, SKIPPED: 1 });
    const [first, second]: EmailLogRow[] = page.body.items;
    assert.deepEqual(first, {
      id: own.id,
      event: "EXAM_RELEASED",
      eventLabel: "Examen liberado",
      subject: "Ya puedes repetir el examen de Rondines",
      to: [],
      status: "SKIPPED",
      date: own.createdAt.toISOString(),
      attempts: 0,
      problem: "Ana no tiene un correo registrado.",
      personId: ana.id
    });
    assert.equal(second!.personId, null, "la copia de TSC no es de nadie");
    assert.deepEqual([second!.subject, second!.to, second!.problem], ["Ana reprobó Rondines: 60%", ["rh-mal@pruebas.local"], null]);
    const failed = await admin.get("/email-log?status=FAILED");
    assert.deepEqual(failed.body.items.map((item: EmailLogRow) => [item.subject, item.problem]), [["Anuncio publicado: Viejo", "No se pudo entregar."]]);
    assert.deepEqual([failed.body.total, failed.body.counts], [1, page.body.counts], "las cuentas no dependen del estado que se pide");
    assert.equal((await admin.get("/email-log?status=OTRO")).status, 400);

    // Todavía no hay por dónde mandarlos.
    const retry = (id: string) => admin.post(`/email-log/${id}/retry`);
    assert.deepEqual([(await retry(own.id)).body.code, (await retry("no-existe")).status], ["EMAIL_OFF", 404]);

    setConfig(mail.config(app.config));
    const nobody = await retry(own.id);
    assert.deepEqual([nobody.status, nobody.body.code], [409, "NO_RECIPIENT"]);
    assert.match(nobody.body.error, /^Ana no tiene un correo registrado\./);

    // Ya le pusieron su correo. Dos toques seguidos mandan uno.
    await prisma.user.update({ where: { id: ana.id }, data: { email: "ana@pruebas.local" } });
    const both = await Promise.all([retry(own.id), retry(own.id)]);
    assert.ok(both.every((response) => response.status === 200));
    const again = await retry(own.id);
    assert.deepEqual([again.body.status, again.body.to, again.body.attempts, again.body.problem], ["SENT", ["ana@pruebas.local"], 1, null]);

    // La copia falló por una dirección mal escrita. Con la regla corregida, el reintento va a la buena.
    mail.set({ unknown: new Set(["rh-mal@pruebas.local"]) });
    await prisma.notificationLog.update({ where: { id: staff.id }, data: { status: "FAILED", attempts: 6 } });
    const bad = await retry(staff.id);
    assert.deepEqual([bad.status, bad.body.status, bad.body.attempts], [200, "FAILED", 7]);
    assert.match(bad.body.problem, /^No se pudo entregar a rh-mal@pruebas\.local\./);
    await admin.put(`/email-rules/${rule.id}`, { event: "QUIZ_FAILED", recipients: ["rh@pruebas.local"], enabled: true });
    const good = await retry(staff.id);
    assert.deepEqual([good.body.status, good.body.to], ["SENT", ["rh@pruebas.local"]]);

    assert.deepEqual(mail.inbox.map((message) => [message.to, message.subject]), [
      ["ana@pruebas.local", "Ya puedes repetir el examen de Rondines"],
      ["rh@pruebas.local", "Ana reprobó Rondines: 60%"]
    ]);
    assert.doesNotMatch(JSON.stringify((await admin.get("/email-log")).body), /secreta|servidor-interno/);
  });
}
