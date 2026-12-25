import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { hashApplicationPassword } from "@tsc-capacita/wp-compat";
import { startApp, type TestUser } from "../test/harness.js";
import { jpg, png } from "../test/images.js";

const PASSWORD = "pato-mesa-4827";
const JPG = jpg(800, 800);

const app = await startApp();
if (app) {
  const { prisma } = app;
  const passwordHash = await hashApplicationPassword(PASSWORD);
  const withToken = (user: TestUser, token: string) => app.as({ ...user, token });

  test("Me dice quién es, dónde trabaja, por dónde empieza y si también estudia", async () => {
    const teacher = await app.user({ roles: ["TEACHER"], name: "Inés Prueba" });
    const service = await app.service({ name: "Torre Prueba", clientName: "Cliente Prueba" });
    await prisma.serviceAssignment.create({ data: { userId: teacher.id, serviceId: service.id, position: "Supervisora" } });
    await prisma.notification.createMany({
      data: [
        { userId: teacher.id, kind: "SYSTEM", title: "Uno" },
        { userId: teacher.id, kind: "SYSTEM", title: "Dos", readAt: new Date() }
      ]
    });
    const first = (await app.as(teacher).get("/me")).body;
    assert.deepEqual(
      [first.name, first.home, first.learns, first.unreadNotices, first.hasPassword, first.service.position, first.service.clientName],
      ["Inés Prueba", "TEACHER", false, 1, false, "Supervisora", "Cliente Prueba"]
    );
    assert.ok(first.permissions.includes("COURSES_CREATE") && !first.permissions.includes("PEOPLE_MANAGE"));
    assert.equal("passwordHash" in first, false);

    const course = await app.course();
    const enrollment = await app.enroll(teacher.id, course.id);
    assert.equal((await app.as(teacher).get("/me")).body.learns, true);
    await prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: "SUSPENDED" } });
    assert.equal((await app.as(teacher).get("/me")).body.learns, false);

    const boss = await app.user({ roles: ["STUDENT", "TEACHER", "ADMIN"] });
    const second = (await app.as(boss).get("/me")).body;
    assert.deepEqual([second.home, second.roles], ["ADMIN", ["ADMIN", "TEACHER", "STUDENT"]]);
  });

  test("la sesión se renueva con el uso, menos en el teléfono compartido", async () => {
    const guard = await app.user();
    const now = Math.floor(Date.now() / 1000);
    const old = (days: number, extra = {}) =>
      withToken(guard, app.server.jwt.sign({ sub: guard.id, v: 0, iat: now - days * 86_400, ...extra })).get("/me");
    const entered = async () => (await prisma.user.findUniqueOrThrow({ where: { id: guard.id } })).lastLoginAt;
    assert.equal((await old(0)).headers["x-session-token"], undefined);
    assert.equal(await entered(), null);
    const renewed = String((await old(2)).headers["x-session-token"]);
    assert.ok(await entered(), "cuenta como la última vez que entró");
    assert.equal((await withToken(guard, renewed).get("/me")).status, 200);
    assert.equal((await old(2, { shared: true })).headers["x-session-token"], undefined);
  });

  test("un colaborador cambia su contacto pero no su nombre, y no se entera de quién es un celular ajeno", async () => {
    const guard = await app.user({ name: "Carla Prueba", email: "carla@pruebas.local", employeeCode: "C-1", passwordHash });
    await app.user({ name: "Nombre Reservado", phone: "5544440000", employeeCode: "R-1" });
    const me = app.as(guard);

    const rename = await me.put("/me", { name: "Otra Persona" });
    assert.equal(rename.status, 403);
    assert.match(rename.body.error, /constancias/);
    // El formulario manda todo: el mismo nombre no es un cambio.
    const phone = "+52 (55) 6666-0000";
    const saved = await me.put("/me", { name: "Carla Prueba", phone, bio: "  Turno de noche ", currentPassword: PASSWORD });
    assert.equal(saved.status, 200);
    assert.deepEqual([saved.body.phone, saved.body.bio], ["5566660000", "Turno de noche"]);

    // Al celular le mandan el enlace para recuperar el acceso: con el teléfono de otra persona abierto no se cambia.
    assert.ok((await me.put("/me", { phone: "55 7777 1111" })).body.fields.currentPassword);
    assert.equal((await me.put("/me", { phone: "55 6666 0000", bio: "Turno de día" })).status, 200, "el mismo celular no es un cambio");

    const taken = await me.put("/me", { phone: "55 4444 0000", currentPassword: PASSWORD });
    assert.deepEqual([taken.status, taken.body.code], [409, "DUPLICATE"]);
    assert.doesNotMatch(JSON.stringify(taken.body), /Reservado/);
    assert.equal((await me.put("/me", { phone: "123" })).body.fields.phone, "Escribe el celular con sus 10 dígitos.");

    // El correo es la llave de la cuenta: pide la contraseña.
    assert.ok((await me.put("/me", { email: "nuevo@pruebas.local" })).body.fields.currentPassword);
    const wrong = await me.put("/me", { email: "nuevo@pruebas.local", currentPassword: "no-es" });
    assert.deepEqual([wrong.status, wrong.body.fields.currentPassword], [400, "Esa no es tu contraseña actual."]);
    const link = await prisma.invitationToken.create({
      data: { userId: guard.id, tokenHash: "enlace-al-correo-de-antes", purpose: "RECOVERY", expiresAt: new Date(Date.now() + 60_000) }
    });
    const moved = await me.put("/me", { email: "Nuevo@pruebas.local", currentPassword: PASSWORD });
    assert.equal(moved.body.email, "nuevo@pruebas.local");
    assert.ok((await prisma.invitationToken.findUniqueOrThrow({ where: { id: link.id } })).expiresAt <= new Date());
    const [logged] = await prisma.auditEvent.findMany({ where: { targetId: guard.id }, orderBy: { createdAt: "desc" }, take: 1 });
    assert.equal(logged!.summary, "Carla Prueba cambió sus datos. Correo: antes carla@pruebas.local, ahora nuevo@pruebas.local.");

    const only = await app.user({ email: null, phone: "5577770000" });
    assert.match((await app.as(only).put("/me", { phone: "" })).body.error, /Falta con qué entrar/);
  });

  test("dos cuentas no se quedan con el mismo celular aunque lo guarden a la vez", async () => {
    const people = await Promise.all([1, 2, 3, 4].map(() => app.user()));
    const answers = await Promise.all(people.map((person) => app.as(person).put("/me", { phone: "5588880000" })));
    assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 409, 409, 409]);
  });

  test("cambiar la contraseña cierra las demás sesiones y deja esta", async () => {
    const guard = await app.user({ email: "dora@pruebas.local", passwordHash });
    // Un teléfono perdido tampoco sigue enseñando sus avisos.
    const lose = (endpoint: string) => prisma.pushSubscription.create({ data: { userId: guard.id, endpoint, p256dh: "a", auth: "b" } });
    const phones = () => prisma.pushSubscription.count({ where: { userId: guard.id } });
    await lose("https://avisos.local/perdido-1");
    const change = (body: object) => app.as(guard).post("/me/password", body);
    assert.ok((await change({ newPassword: "otra-clave-55" })).body.fields.currentPassword);
    assert.ok((await change({ currentPassword: PASSWORD, newPassword: PASSWORD })).body.fields.newPassword);
    assert.ok((await change({ currentPassword: PASSWORD, newPassword: "dora@pruebas.local" })).body.fields.newPassword);
    const changed = await change({ currentPassword: PASSWORD, newPassword: "otra-clave-55" });
    assert.equal(changed.status, 200);
    assert.equal(await phones(), 0);
    assert.equal((await app.as(guard).get("/me")).status, 401);
    const current = withToken(guard, changed.body.token);
    assert.equal((await current.get("/me")).status, 200);

    await lose("https://avisos.local/perdido-2");
    const closed = await current.post("/me/logout-others");
    assert.equal(await phones(), 0);
    assert.equal((await current.get("/me")).status, 401);
    assert.equal((await withToken(guard, closed.body.token).get("/me")).status, 200);
    const login = await app.as(null).post("/auth/login", { identifier: "dora@pruebas.local", password: "otra-clave-55" });
    assert.equal(login.status, 200);
  });

  test("con una contraseña temporal solo se puede escoger la propia", async () => {
    const guard = await app.user({ passwordHash, mustChangePassword: true });
    const blocked = await app.as(guard).get("/me/logout-others");
    assert.equal(blocked.status, 404);
    const closed = await app.as(guard).post("/me/logout-others");
    assert.deepEqual([closed.status, closed.body.code], [403, "PASSWORD_CHANGE_REQUIRED"]);
    assert.equal((await app.as(guard).get("/me")).body.mustChangePassword, true);
    const chosen = await app.as(guard).post("/me/password", { newPassword: "mi-clave-propia" });
    assert.equal(chosen.status, 200);
    assert.equal((await withToken(guard, chosen.body.token).get("/me")).body.mustChangePassword, false);
  });

  test("la foto y la firma se reemplazan sin dejar archivos sueltos, y son privadas", async () => {
    const teacher = await app.user({ roles: ["TEACHER"] });
    const me = app.as(teacher);
    const onDisk = async (url: string) => {
      const { storageKey } = await prisma.asset.findUniqueOrThrow({ where: { id: url.split("/")[2]! } });
      return path.join(app.config.localStorageRoot, storageKey);
    };
    const first = (await me.upload("/me/photo", JPG)).body.photoUrl;
    const file = await onDisk(first);
    assert.ok(existsSync(file));
    assert.equal((await app.as(null).get(first)).status, 200);
    assert.equal((await app.as(null).get(first.split("?")[0])).status, 410);

    await Promise.all([me.upload("/me/photo", JPG), me.upload("/me/photo", JPG)]);
    assert.equal(existsSync(file), false);
    assert.equal(await prisma.asset.count({ where: { uploadedById: teacher.id } }), 1);
    assert.equal((await me.delete("/me/photo")).body.photoUrl, null);
    assert.equal((await me.delete("/me/photo")).status, 200);
    assert.equal(await prisma.asset.count({ where: { uploadedById: teacher.id } }), 0);

    const white = await me.upload("/me/signature", JPG);
    assert.equal(white.status, 415);
    assert.match(white.body.error, /PNG/);
    const broken = png(600, 200);
    const cut = await me.upload("/me/signature", { ...broken, bytes: broken.bytes.subarray(0, broken.bytes.length - 30) });
    assert.equal(cut.status, 400);
    assert.match((await me.upload("/me/signature", png(120, 40))).body.error, /borrosa/);
    assert.equal(await prisma.asset.count({ where: { uploadedById: teacher.id } }), 0);
    // Una foto de pocos bytes que abierta ocuparía 2 GB traba a quien vea la lista de personas.
    const bomb = jpg(23_000, 23_000);
    assert.match((await me.upload("/me/photo", bomb)).body.error, /demasiado grande/);
    assert.match((await me.upload("/me/signature", png(2000, 1500))).body.error, /Recórtala/);
    assert.equal(await prisma.asset.count({ where: { uploadedById: teacher.id } }), 0);
    // Quien no capacita no firma nada.
    assert.equal((await app.as(await app.user()).upload("/me/signature", png(600, 200))).status, 403);
    assert.ok((await me.upload("/me/signature", png(600, 200))).body.signatureUrl);
    assert.equal((await me.delete("/me/signature")).body.signatureUrl, null);
  });
}
