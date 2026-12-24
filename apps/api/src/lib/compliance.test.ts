import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { countAll, countBy, countsOf, courseAppliesTo, mergeServices, serviceStats, toCompliance } from "./compliance.js";

test("el semáforo sale del porcentaje", () => {
  const light = { green: 90, yellow: 86 };
  assert.equal(toCompliance({ assigned: 10, accredited: 9 }, light).light, "GREEN");
  assert.equal(toCompliance({ assigned: 100, accredited: 86 }, light).light, "YELLOW");
  assert.equal(toCompliance({ assigned: 100, accredited: 85 }, light).light, "RED");
  assert.deepEqual(toCompliance({ assigned: 0, accredited: 0 }, light), { assigned: 0, accredited: 0, percent: null, light: "NONE" });
});

test("un curso le toca a su puesto aunque se haya escrito sin acentos", () => {
  assert.equal(courseAppliesTo(["Operador de rondín"], " operador de Rondin"), true);
  assert.equal(courseAppliesTo(["Operador de rondín"], "Guardia"), false);
  assert.deepEqual([courseAppliesTo([], null), courseAppliesTo(["Guardia"], null)], [true, false]);
});

const app = await startApp();
if (app) {
  const now = new Date();
  const past = new Date(now.getTime() - 86_400_000);

  test("un servicio cuenta a su gente de hoy por cada curso que le toca, asignado o no", async () => {
    const orders = await app.course({ kind: "SITE_ORDERS" });
    const bosses = await app.course();
    const draft = await app.course({ status: "DRAFT" });
    const site = await app.service({ courseIds: [orders.id, draft.id] });
    await app.prisma.serviceCourse.create({ data: { serviceId: site.id, courseId: bosses.id, positions: ["Jefe de turno"] } });

    const [guard, boss, gone, disabled] = await Promise.all([
      app.user(),
      app.user(),
      app.user(),
      app.user({ status: "DISABLED" })
    ]);
    await app.prisma.serviceAssignment.createMany({
      data: [
        { serviceId: site.id, userId: guard.id, position: "Guardia" },
        { serviceId: site.id, userId: boss.id, position: "jefe de turno " },
        { serviceId: site.id, userId: gone.id, position: "Guardia", endedAt: past },
        { serviceId: site.id, userId: disabled.id, position: "Guardia" }
      ]
    });
    await app.enroll(guard.id, orders.id, { status: "COMPLETED", accreditedAt: past });
    await app.enroll(boss.id, orders.id, { expiresAt: past });

    const stats = (await serviceStats({ id: site.id }, now)).get(site.id)!;
    assert.equal(stats.people.length, 2);
    assert.equal(stats.assigned, 3);
    assert.equal(stats.accredited, 1);
    assert.equal(stats.ready, 1);
    assert.equal(stats.siteOrders, "PUBLISHED");
    const bossStats = stats.people.find((person) => person.userId === boss.id)!;
    assert.deepEqual(
      bossStats.missing.map((item) => [item.courseId, item.status, item.overdue]),
      [
        [orders.id, "OVERDUE", true],
        [bosses.id, null, false]
      ]
    );
  });

  test("quien trabaja en dos servicios del mismo cliente se cuenta una vez", async () => {
    const course = await app.course();
    const first = await app.service({ courseIds: [course.id] });
    const second = await app.service({ courseIds: [course.id] });
    const relief = await app.user();
    await app.prisma.serviceAssignment.createMany({
      data: [first, second].map((site) => ({ serviceId: site.id, userId: relief.id, position: "Guardia" }))
    });
    await app.enroll(relief.id, course.id, { status: "COMPLETED", accreditedAt: past });
    const stats = await serviceStats({ id: { in: [first.id, second.id] } }, now);
    assert.deepEqual(mergeServices([...stats.values()]), { assigned: 1, accredited: 1, people: 1, ready: 1 });
  });

  test("los conteos dejan fuera las pausas y las bajas", async () => {
    const course = await app.course();
    const people = await Promise.all([app.user(), app.user(), app.user(), app.user({ status: "DISABLED" })]);
    await app.enroll(people[0]!.id, course.id, { status: "COMPLETED", accreditedAt: past });
    await app.enroll(people[1]!.id, course.id, { reinforcementPending: true, expiresAt: past });
    await app.enroll(people[2]!.id, course.id, { status: "SUSPENDED" });
    await app.enroll(people[3]!.id, course.id, { expiresAt: past });
    const expected = { assigned: 2, accredited: 1, overdue: 1, reinforcement: 1 };
    assert.deepEqual(countsOf(await countBy("courseId", { courseId: course.id }, now), course.id), expected);
    assert.deepEqual(await countAll({ courseId: course.id }, now), { ...expected, people: 2 });
    assert.deepEqual(countsOf(new Map(), "nadie"), { assigned: 0, accredited: 0, overdue: 0, reinforcement: 0 });
  });
}
