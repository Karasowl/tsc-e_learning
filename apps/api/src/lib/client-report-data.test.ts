import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClientReportData } from "../contract.js";
import { FULL_REPORT, reportFixtures } from "../test/client-reports.js";
import { startApp, type TestUser } from "../test/harness.js";
import { clientRows, serviceRows } from "./rows.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const { now, at, accredit, site, place } = reportFixtures(app);

  test("con la gente y los cursos de hoy dice lo mismo que la tarjeta del servicio y la del cliente", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const [first, second, draft] = [await app.course(), await app.course(), await app.course({ status: "DRAFT" })];
    const north = await site({ name: "Norte", clientName: "Cliente Doble", courses: [first, second, draft] });
    const south = await prisma.service.create({
      data: { name: "Sur", clientId: north.clientId, courses: { create: [{ courseId: first.id, positions: ["Jefe de turno"], createdAt: at(-100) }] } }
    });
    const people = await Promise.all(Array.from({ length: 7 }, () => app.user()));
    const [done, renewing, expired, paused, nobody, both, chief] = people as [TestUser, TestUser, TestUser, TestUser, TestUser, TestUser, TestUser];
    for (const person of people) {
      await place(person, north.id);
    }
    await place(both, south.id, -50, undefined, "jefe de turno ");
    await place(chief, south.id, -50, undefined, "Guardia");
    await accredit(done, first, { on: -20, score: 90, folio: "A1" });
    await accredit(both, first, { on: -20, score: 90, folio: "A2" });
    // Acreditó hace 200 días y ya empezó otra vuelta: la anterior le vale 65 días más.
    await app.enroll(renewing.id, first.id, { cycle: 2, enrolledAt: at(-5), accreditedAt: at(-200), accreditedUntil: at(65), scorePercent: 85 });
    await prisma.enrollmentCycle.create({
      data: { userId: renewing.id, courseId: first.id, cycle: 1, enrolledAt: at(-210), completedAt: at(-200), scorePercent: 85, courseVersion: 1, reason: "Renovación" }
    });
    await accredit(expired, first, { on: -100, score: 90, folio: "A3", until: -1 });
    await app.enroll(paused.id, first.id, { status: "SUSPENDED" });
    await app.enroll(nobody.id, second.id);

    const today = { from: at(-30).toISOString(), to: at(0).toISOString() };
    const ask = async (input: object) => {
      const { status, body } = await app.as(admin).post("/client-reports/preview", { title: "Hoy", ...today, options: FULL_REPORT, ...input });
      assert.equal(status, 200, JSON.stringify(body));
      return body as ClientReportData;
    };
    const [service] = await serviceRows({ id: north.id }, now);
    const [client] = await clientRows({ id: north.clientId }, now);
    const one = await ask({ serviceId: north.id });
    const all = await ask({ clientId: north.clientId });
    assert.deepEqual(one.summary?.compliance, service!.compliance);
    assert.deepEqual([one.summary?.compliance.accredited, one.summary?.compliance.assigned], [3, 14]);
    // Quien está en los dos servicios cuenta una vez por curso.
    assert.deepEqual(all.summary?.compliance, client!.compliance);
    assert.equal(all.people?.find((person) => person.name === both.displayName)?.serviceName, "Sur y Norte");

    // Hace un mes la vencida todavía valía y la que se renueva también.
    const before = await ask({ serviceId: north.id, from: at(-60).toISOString(), to: at(-2).toISOString() });
    assert.equal(before.summary?.compliance.accredited, 4);
    // Con cursos escogidos solo se mide eso, y lo dice.
    const chosen = await ask({ serviceId: north.id, courseIds: [second.id] });
    assert.deepEqual([chosen.summary?.compliance.assigned, chosen.courses?.length], [7, 1]);
    assert.match(chosen.scopeNote, /1 curso, no todos los que se piden ahí/);
    // Uno que el servicio no pide cuenta solo para quien lo tiene, y se avisa.
    const extra = await app.course({ title: "Manejo de perros" });
    await app.enroll(nobody.id, extra.id);
    const added = await ask({ serviceId: north.id, courseIds: [extra.id] });
    assert.deepEqual([added.summary?.compliance.assigned, added.summary?.compliance.accredited], [1, 0]);
    assert.ok(added.warnings.includes("Ningún servicio del reporte pide Manejo de perros. Solo cuenta para quien lo tiene asignado."));
  });
}
