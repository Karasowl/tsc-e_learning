import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mock, test } from "node:test";
import { hashApplicationPassword, hashPhpPass } from "@tsc-capacita/wp-compat";
import { OAuth2Client } from "google-auth-library";
import nodemailer from "nodemailer";
import { startApp } from "../test/harness.js";

const PASSWORD = "pato-mesa-4827";
const app = await startApp();
if (app) {
  const { prisma } = app;
  const passwordHash = await hashApplicationPassword(PASSWORD);
  let address = 10;
  /** Cada recorrido llega de una dirección distinta, para que los fallos de uno no frenen a otro. */
  const from = (remoteAddress = `10.0.0.${(address += 1)}`) => ({
    remoteAddress,
    post: async (url: string, payload: object) => {
      const response = await app.server.inject({ method: "POST", url, payload, remoteAddress });
      return { status: response.statusCode, body: response.json() };
    }
  });
  const login = (identifier: string, password: string, client = from()) => client.post("/auth/login", { identifier, password });
  const linkFor = async (userId: string, data: { expiresAt?: Date; purpose?: "ACTIVATION" | "RECOVERY" } = {}) => {
    const token = `prueba-${Math.random()}`;
    await prisma.invitationToken.create({
      data: {
        userId,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
        ...data
      }
    });
    return `/auth/invitation/${token}`;
  };

  test("entra con su correo, su número de empleado o su celular, como los escriba", async () => {
    const guard = await app.user({
      name: "Ana Prueba",
      email: "ana@pruebas.local",
      employeeCode: "TSC-0101",
      phone: "5511110101",
      passwordHash
    });
    for (const identifier of ["  ANA@pruebas.local ", "tsc-0101", "+52 1 55 1111 0101"]) {
      const session = await login(identifier, PASSWORD);
      assert.equal(session.status, 200, identifier);
      assert.equal(session.body.user.id, guard.id);
      assert.equal(session.body.user.home, "STUDENT");
      assert.equal(session.body.user.learns, true);
    }
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: guard.id } });
    assert.ok(stored.lastLoginAt);

    // En la caseta dura un turno. En su teléfono, semanas.
    const hours = (token: string) => {
      const { exp, iat } = app.server.jwt.decode<{ exp: number; iat: number }>(token)!;
      return (exp - iat) / 3600;
    };
    const shared = await from().post("/auth/login", { identifier: "tsc-0101", password: PASSWORD, shared: true });
    assert.equal(hours(shared.body.token), 12);
    assert.ok(hours((await login("tsc-0101", PASSWORD)).body.token) > 24 * 7);
  });

  test("ni el mensaje ni el tiempo dicen si una cuenta existe", async () => {
    await app.user({ email: "existe@pruebas.local", passwordHash });
    await app.user({ email: "invitada@pruebas.local", status: "INVITED" });
    // Como las guardaba la plataforma anterior: se comparan muy rápido.
    await app.user({ email: "antigua@pruebas.local", legacyPasswordHash: hashPhpPass("otra-clave", "$P$B12345678")! });
    await app.user({ email: "suspendida@pruebas.local", status: "DISABLED", passwordHash });
    const answers = new Set<string>();
    for (const name of ["nadie", "existe", "invitada", "antigua", "suspendida"]) {
      const start = performance.now();
      const { status, body } = await login(`${name}@pruebas.local`, "no-es-esta");
      assert.equal(status, 401);
      assert.ok(performance.now() - start > 60, `${name} contestó demasiado rápido`);
      answers.add(JSON.stringify(body));
    }
    assert.equal(answers.size, 1);
    const [answer = ""] = answers;
    assert.match(answer, /enlace de activación/);
    assert.match(answer, /"code":"INVALID_CREDENTIALS"/);
  });

  test("una cuenta suspendida solo se entera con su contraseña, y sabe a quién llamar", async () => {
    await prisma.orgSetting.create({
      data: { key: "support", value: { name: "Mesa de ayuda", whatsapp: "5599990000", email: "" } }
    });
    const { forgetSettings } = await import("../lib/settings.js");
    forgetSettings();
    await app.user({ email: "baja@pruebas.local", status: "DISABLED", passwordHash });
    const known = await login("baja@pruebas.local", PASSWORD);
    assert.equal(known.status, 403);
    assert.equal(known.body.code, "DISABLED");
    assert.match(known.body.error, /Mesa de ayuda: WhatsApp 5599990000/);
    const info = await app.as(null).get("/public/info");
    assert.deepEqual(info.body, { googleClientId: null, support: { name: "Mesa de ayuda", whatsapp: "5599990000", email: "" } });
  });

  test("una contraseña de la plataforma anterior se guarda de nuevo, sin deshacer un cambio", async () => {
    const legacyPasswordHash = hashPhpPass(PASSWORD, "$P$Babcdefgh")!;
    const guard = await app.user({ email: "heredada@pruebas.local", legacyPasswordHash, legacyPasswordAlgo: "phpass" });
    assert.equal((await login("heredada@pruebas.local", PASSWORD)).status, 200);
    const first = await prisma.user.findUniqueOrThrow({ where: { id: guard.id } });
    assert.equal(first.legacyPasswordHash, null);
    assert.match(first.passwordHash!, /^\$2b\$12\$/);
    assert.equal((await login("heredada@pruebas.local", PASSWORD)).status, 200);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: guard.id } })).passwordHash, first.passwordHash);

    // Mientras entra con la anterior, alguien le pone otra: manda la nueva.
    const racing = await app.user({ email: "carrera@pruebas.local", legacyPasswordHash });
    const entering = login("carrera@pruebas.local", PASSWORD);
    await new Promise((resolve) => setTimeout(resolve, 60));
    await prisma.user.update({ where: { id: racing.id }, data: { passwordHash, legacyPasswordHash: null, tokenVersion: 1 } });
    await entering;
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: racing.id } })).passwordHash, passwordHash);
  });

  test("adivinar se frena aunque sea todo a la vez, y entrar bien empieza de cero", async () => {
    const guard = await app.user({ email: "blanco@pruebas.local", employeeCode: "B-1", passwordHash });
    const thief = from();
    const burst = await Promise.all(Array.from({ length: 20 }, (_, index) => login("blanco@pruebas.local", `clave-${index}`, thief)));
    assert.equal(burst.filter((answer) => answer.status === 401).length, 8);
    const stopped = burst.find((answer) => answer.status === 429)!;
    assert.equal(stopped.body.code, "TOO_MANY");
    assert.match(stopped.body.error, /15 minutos/);
    // Ni con la buena ni con otro de sus datos desde ese lugar. Desde el suyo, sí.
    assert.equal((await login("B-1", PASSWORD, thief)).status, 429);
    const home = from();
    assert.equal((await login("blanco@pruebas.local", PASSWORD, home)).status, 200);

    for (let round = 0; round < 2; round += 1) {
      await Promise.all(Array.from({ length: 7 }, () => login("blanco@pruebas.local", "me-equivoqué", home)));
      assert.equal((await login("blanco@pruebas.local", PASSWORD, home)).status, 200);
    }
    // Una contraseña nueva abre la puerta aunque ese lugar estuviera frenado.
    await prisma.user.update({ where: { id: guard.id }, data: { tokenVersion: { increment: 1 } } });
    assert.equal((await login("blanco@pruebas.local", PASSWORD, thief)).status, 200);
  });

  test("con Google entra quien ya tiene cuenta activa con ese correo", async (context) => {
    assert.equal((await from().post("/auth/google", { credential: "x" })).status, 503);
    app.config.googleClientId = "cliente-de-prueba";
    context.after(() => {
      app.config.googleClientId = undefined;
      mock.restoreAll();
    });
    const guard = await app.user({ email: "google@pruebas.local" });
    await app.user({ email: "invitado-g@pruebas.local", status: "INVITED" });
    await app.user({ email: "baja-g@pruebas.local", status: "DISABLED" });
    const says = (payload: object | null, shared = false) => {
      mock.restoreAll();
      mock.method(OAuth2Client.prototype, "verifyIdToken", async () => {
        if (!payload) {
          throw new Error("firma inválida");
        }
        return { getPayload: () => payload };
      });
      return from().post("/auth/google", { credential: "x", shared });
    };
    const session = await says({ email: "Google@pruebas.local", email_verified: true });
    assert.equal(session.status, 200);
    assert.equal(session.body.user.id, guard.id);
    assert.equal(session.body.user.hasPassword, false);
    // En un teléfono compartido dura un turno, igual que con contraseña.
    const onDuty = await says({ email: "google@pruebas.local", email_verified: true }, true);
    const { exp, iat } = app.server.jwt.decode<{ exp: number; iat: number }>(onDuty.body.token)!;
    assert.equal((exp - iat) / 3600, 12);
    assert.equal((await says({ email: "google@pruebas.local", email_verified: false })).status, 401);
    assert.equal((await says(null)).status, 401);
    for (const email of ["nadie@pruebas.local", "invitado-g@pruebas.local"]) {
      const answer = await says({ email, email_verified: true });
      assert.deepEqual([answer.status, answer.body.code], [404, "NO_ACCOUNT"]);
    }
    assert.equal((await says({ email: "baja-g@pruebas.local", email_verified: true })).body.code, "DISABLED");
  });

  test("una invitación activa la cuenta una sola vez, aunque la respuesta se pierda", async () => {
    const guard = await app.user({ name: "Beto Prueba", email: null, employeeCode: "TSC-0202", status: "INVITED" });
    await app.user({ name: "Dueña del celular", phone: "5522220000" });
    const url = await linkFor(guard.id);
    const other = await linkFor(guard.id);
    const info = await app.as(null).get(url);
    assert.deepEqual(info.body, { purpose: "ACTIVATION", name: "Beto Prueba", identifier: "TSC-0202", hasPhone: false });

    const send = (payload: object) => from().post(`${url}/activate`, payload);
    assert.equal((await send({ password: "corta" })).body.fields.password, "Escribe al menos 8 caracteres.");
    assert.match((await send({ password: "12345678" })).body.error, /fácil de adivinar/);
    assert.match((await send({ password: "tsc-0202" })).body.error, /fácil de adivinar/);
    const taken = await send({ password: PASSWORD, phone: "55 2222 0000" });
    assert.equal(taken.status, 409);
    assert.equal(taken.body.fields.phone, "Ese celular ya está registrado en otra cuenta.");

    // Doble toque: las dos entran y la cuenta se activa una vez.
    const both = await Promise.all([send({ password: PASSWORD, phone: "55 3333 0000" }), send({ password: PASSWORD, phone: "55 3333 0000" })]);
    assert.deepEqual(both.map((answer) => answer.status), [200, 200]);
    for (const { body } of both) {
      const me = await app.as({ id: guard.id, displayName: "", token: body.token }).get("/me");
      assert.equal(me.status, 200);
      assert.equal(me.body.phone, "5533330000");
    }
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: guard.id } });
    assert.equal(stored.status, "ACTIVE");
    assert.equal(stored.tokenVersion, 1);
    assert.equal(await prisma.auditEvent.count({ where: { targetId: guard.id, action: "USER_INVITE_ACTIVATED" } }), 1);

    // Reintento más tarde con la misma contraseña: entra. Con otra, se le dice que ya se usó.
    assert.equal((await send({ password: PASSWORD })).status, 200);
    const late = await send({ password: "otra-clave-9" });
    assert.deepEqual([late.status, late.body.code], [410, "USED"]);
    assert.equal((await app.as(null).get(other)).body.code, "USED");
    assert.equal((await app.as(null).get("/auth/invitation/inventado")).status, 404);
  });

  test("un enlace vencido o de una cuenta suspendida no abre nada", async () => {
    const guard = await app.user({ status: "INVITED" });
    const old = await linkFor(guard.id, { expiresAt: new Date(Date.now() - 1000) });
    const answer = await from().post(`${old}/activate`, { password: PASSWORD });
    assert.deepEqual([answer.status, answer.body.code], [410, "EXPIRED"]);
    const suspended = await app.user({ status: "DISABLED" });
    const valid = await linkFor(suspended.id);
    assert.equal((await app.as(null).get(valid)).body.code, "EXPIRED");
    assert.equal((await from().post(`${valid}/activate`, { password: PASSWORD })).status, 410);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: suspended.id } })).passwordHash, null);
  });

  test("recuperar el acceso contesta igual siempre y manda un solo correo que sirve una vez", async (context) => {
    const sent: Array<{ to: string; text: string }> = [];
    let broken = false;
    mock.method(nodemailer, "createTransport", () => ({
      sendMail: async (message: { to: string; text: string }) => {
        if (broken) {
          throw new Error("el servidor de correo no contesta");
        }
        sent.push(message);
        return { messageId: "1" };
      }
    }));
    const before = { nodeEnv: app.config.nodeEnv, smtp: app.config.smtp };
    Object.assign(app.config, { nodeEnv: "production", smtp: { ...before.smtp, host: "correo.local", user: "u", password: "p" } });
    context.after(() => {
      Object.assign(app.config, before);
      mock.restoreAll();
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 250));

    const guard = await app.user({ email: "olvido@pruebas.local", passwordHash });
    await app.user({ email: "invitado-r@pruebas.local", status: "INVITED" });
    await app.user({ email: "baja-r@pruebas.local", status: "DISABLED", passwordHash });
    broken = true;
    assert.deepEqual((await from().post("/auth/recover", { identifier: "olvido@pruebas.local" })).body, { ok: true });
    await settle();
    broken = false;
    // El primero no salió: el siguiente sí se manda, y el doble toque no repite.
    for (const identifier of ["OLVIDO@pruebas.local", "olvido@pruebas.local", "invitado-r@pruebas.local", "baja-r@pruebas.local", "nadie"]) {
      const answer = await from().post("/auth/recover", { identifier });
      assert.deepEqual([answer.status, answer.body], [200, { ok: true }]);
      await settle();
    }
    assert.deepEqual(sent.map((message) => message.to), ["olvido@pruebas.local"]);

    const token = /\/recuperar\/([\w-]+)/.exec(sent[0]!.text)![1]!;
    assert.equal((await app.as(null).get(`/auth/invitation/${token}`)).body.purpose, "RECOVERY");
    const session = await from().post(`/auth/invitation/${token}/activate`, { password: "nueva-clave-33" });
    assert.equal(session.status, 200);
    assert.equal((await app.as(guard).get("/me")).status, 401);
    assert.equal((await login("olvido@pruebas.local", PASSWORD)).status, 401);
    assert.equal((await login("olvido@pruebas.local", "nueva-clave-33")).status, 200);

    const insisting = from();
    const tries = [1, 2, 3, 4].map(() => insisting.post("/auth/recover", { identifier: "quien-sea" }));
    assert.deepEqual((await Promise.all(tries)).map((answer) => answer.status), [200, 200, 200, 429]);
  });
}
