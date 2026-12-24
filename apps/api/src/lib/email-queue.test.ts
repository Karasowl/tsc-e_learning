import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Prisma } from "@prisma/client";
import { fakeMail } from "../test/fake-mail.js";
import { startApp } from "../test/harness.js";
import { setConfig } from "./config.js";
import { deliverEmails, emailProblem, retryEmail } from "./email-queue.js";
import { examReleased } from "./events.js";
import { transaction } from "./notify.js";
import { fromLocal } from "./time.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const mail = await fakeMail();
  const now = fromLocal(2026, 12, 23, 12);
  const after = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

  const staffCopy = (sentTo: string[], data: Partial<Prisma.NotificationLogUncheckedCreateInput> = {}) =>
    prisma.notificationLog.create({
      data: {
        eventType: "EXAM_RELEASED",
        payload: { audience: "STAFF", personName: "Ana", quizTitle: "Final", courseTitle: "Rondines" },
        sentTo,
        status: "PENDING",
        createdAt: now,
        ...data
      }
    });
  const logOf = (id: string) => prisma.notificationLog.findUniqueOrThrow({ where: { id } });
  const working = { login: true, sender: true, full: false, hangUp: false };
  const arrivedTo = () => mail.inbox.splice(0).map((message) => message.to);

  beforeEach(async () => {
    setConfig(mail.config(app.config));
    mail.set(working);
    mail.inbox.length = 0;
    await prisma.notificationLog.deleteMany();
  });

  test("cada quien recibe el suyo, con el enlace a su pantalla y sin ver a los demás", async () => {
    const ana = await app.user({ name: "Ana <script>", email: "Ana@Pruebas.local" });
    await prisma.notificationRule.create({
      data: { eventType: "EXAM_RELEASED", recipients: ["rh@pruebas.local", "gerencia@pruebas.local"], subject: "Examen liberado" }
    });
    const about = { userId: ana.id, courseId: "rondines", courseTitle: "Rondines & más", quizTitle: "Final" };
    await transaction((tx) => examReleased(tx, { ...about, now }));

    // Sin correo configurado no se toca nada: se manda cuando lo haya.
    setConfig(app.config);
    assert.equal(await deliverEmails(after(1)), 0);
    assert.equal(await prisma.notificationLog.count({ where: { status: "PENDING", attempts: 0 } }), 2);

    // Dos servidores a la vez.
    setConfig(mail.config(app.config));
    const sent = await Promise.all([deliverEmails(after(1)), deliverEmails(after(1))]);
    assert.equal(sent[0]! + sent[1]!, 2);
    const messages = [...mail.inbox].sort((a, b) => a.to.localeCompare(b.to));
    assert.deepEqual(messages.map((message) => [message.to, message.subject]), [
      ["ana@pruebas.local", "Ya puedes repetir el examen de Rondines & más"],
      ["gerencia@pruebas.local", "Examen liberado a Ana <script>: Rondines & más"],
      ["rh@pruebas.local", "Examen liberado a Ana <script>: Rondines & más"]
    ]);
    assert.match(messages[0]!.text, /Ir al curso: https:\/\/capacitacion\.pruebas\.local\/cursos\/rondines/);
    assert.match(messages[2]!.html, new RegExp(`href="https://capacitacion.pruebas.local/gestion/personas/${ana.id}"`));
    assert.match(messages[0]!.html, /Rondines &amp; más.*Hola, Ana &lt;script&gt;\./s);
    assert.doesNotMatch(messages[0]!.html + messages[2]!.html, /<script>/);
    assert.doesNotMatch(messages[2]!.text, /gerencia|Hola/);

    const logs = await prisma.notificationLog.findMany();
    assert.ok(logs.every((log) => log.status === "SENT" && log.attempts === 1 && log.providerId && !log.nextAttemptAt));
    assert.equal(await deliverEmails(after(600)), 0);
    assert.deepEqual(arrivedTo().length, 3);
  });

  test("si a uno no le llega se vuelve a intentar solo con él, cada vez más espaciado", async () => {
    mail.set({ unknown: new Set(["mal-escrito@pruebas.local"]) });
    const { id } = await staffCopy(["rh@pruebas.local", "mal-escrito@pruebas.local", "gerencia@pruebas.local"]);

    let clock = 0;
    const waits: number[] = [];
    await deliverEmails(after(clock));
    assert.deepEqual(arrivedTo(), ["rh@pruebas.local", "gerencia@pruebas.local"]);
    for (let log = await logOf(id); log.nextAttemptAt; log = await logOf(id)) {
      assert.equal(log.status, "PENDING");
      const wait = (log.nextAttemptAt.getTime() - after(clock).getTime()) / 60_000;
      // Antes de tiempo no se toca.
      await deliverEmails(after(clock + wait - 0.5));
      assert.equal((await logOf(id)).attempts, log.attempts);
      waits.push(wait);
      clock += wait;
      await deliverEmails(after(clock));
    }
    assert.deepEqual(waits, [1, 5, 30, 120, 360]);
    assert.deepEqual(arrivedTo(), []);
    const failed = await logOf(id);
    assert.deepEqual([failed.status, failed.attempts], ["FAILED", 6]);
    assert.equal(
      emailProblem(failed),
      "No se pudo entregar a mal-escrito@pruebas.local. Puede que la dirección esté mal escrita o ya no exista."
    );
    assert.equal(await deliverEmails(after(clock + 1000)), 0);

    // Alguien lo reintenta: solo sale el que faltaba.
    mail.set({ unknown: new Set() });
    const [first, second] = await Promise.all([retryEmail(id, after(clock)), retryEmail(id, after(clock))]);
    const done = first ?? second;
    assert.ok(done && (first === null || second === null));
    assert.equal(done.log.status, "SENT");
    assert.equal(emailProblem(done.log), null);
    assert.deepEqual(arrivedTo(), ["mal-escrito@pruebas.local"]);
  });

  test("si el servicio de correo falla se detiene, dice por qué sin enseñar claves y sale después", async () => {
    const refused = "El servicio de correo rechazó el envío. Si se repite, avisa a soporte: puede que se llegara al límite de correos por día.";
    const failures = [
      [{ login: false }, "El servicio de correo no aceptó la cuenta de la plataforma. Avisa a soporte."],
      [{ sender: false }, refused],
      [{ full: true }, refused],
      // Contesta y corta: antes, este se quedaba intentando para siempre.
      [{ hangUp: true }, "No hubo conexión con el servicio de correo."]
    ] as const;
    for (const [mode, problem] of failures) {
      await prisma.notificationLog.deleteMany();
      const first = await staffCopy(["rh@pruebas.local", "gerencia@pruebas.local"]);
      const next = await staffCopy(["otro@pruebas.local"], { createdAt: after(1) });
      mail.set(mode);
      await assert.rejects(deliverEmails(after(2)), /no está aceptando envíos/);
      const log = await logOf(first.id);
      assert.deepEqual([log.status, log.attempts, emailProblem(log)], ["PENDING", 1, problem]);
      assert.doesNotMatch(JSON.stringify(log), /secreta|servidor-interno|127\.0\.0\.1/);
      // A los demás ni se les intentó: conservan todas sus oportunidades.
      assert.equal((await logOf(next.id)).attempts, 0);

      mail.set(working);
      assert.equal(await deliverEmails(after(3)), 2);
      assert.deepEqual(arrivedTo(), ["rh@pruebas.local", "gerencia@pruebas.local", "otro@pruebas.local"]);
    }
  });

  test("lo que cambió mientras esperaba se respeta, y lo viejo ya no sale", async () => {
    const waiting = async (data: Prisma.UserUpdateInput, name: string) => {
      const person = await app.user({ name, email: `${name}@pruebas.local`.toLowerCase() });
      const log = await staffCopy([`${name}@pruebas.local`.toLowerCase()], {
        userId: person.id,
        payload: { audience: "PERSON", personName: name, quizTitle: "Final", courseTitle: "Rondines" }
      });
      await prisma.user.update({ where: { id: person.id }, data });
      return log.id;
    };
    const moved = await waiting({ email: "nuevo@pruebas.local" }, "Cambio");
    const quiet = await waiting({ notificationPrefs: { mutedKinds: [], email: false } }, "Silencio");
    const gone = await waiting({ status: "DISABLED" }, "Baja");
    const none = await waiting({ email: null, employeeCode: "E-1" }, "Sinmail");
    const old = await staffCopy(["rh@pruebas.local"], { createdAt: after(-7 * 24 * 60 - 1) });
    const recent = await staffCopy(["rh@pruebas.local"], { createdAt: after(-6 * 24 * 60) });

    assert.equal(await deliverEmails(now), 2);
    assert.deepEqual(arrivedTo(), ["rh@pruebas.local", "nuevo@pruebas.local"]);
    const results = await Promise.all([moved, quiet, gone, none, old.id, recent.id].map(logOf));
    assert.deepEqual(results.map((log) => [log.status, emailProblem(log)]), [
      ["SENT", null],
      ["SKIPPED", "Silencio apagó los correos en su perfil."],
      ["SKIPPED", "La cuenta de Baja está dada de baja."],
      ["SKIPPED", "Sinmail no tiene un correo registrado."],
      ["FAILED", "Se quedó esperando más de 7 días y ya no se mandó."],
      ["SENT", null]
    ]);
    assert.deepEqual(results[0]!.sentTo, ["nuevo@pruebas.local"]);
  });

  test("un registro de la versión anterior le habla distinto a la persona y a TSC", async () => {
    const person = await app.user({ email: "eva@pruebas.local" });
    await staffCopy(["eva@pruebas.local", "rh@pruebas.local"], {
      eventType: "QUIZ_FAILED",
      userId: person.id,
      payload: { studentName: "Eva", quizTitle: "Final", courseTitle: "Rondines", scorePercent: 50 }
    });
    assert.equal(await deliverEmails(now), 1);
    assert.deepEqual(mail.inbox.map((message) => [message.to, message.subject]), [
      ["eva@pruebas.local", "No aprobaste el examen de Rondines"],
      ["rh@pruebas.local", "Eva reprobó Rondines: 50 %"]
    ]);
  });
}
