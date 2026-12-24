import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { applyAssignments } from "./assignments.js";
import { countAll, countBy, countsOf, courseAppliesTo, mergeServices, serviceStats, toCompliance } from "./compliance.js";
import { transaction } from "./notify.js";
import { trainingFilter } from "./people.js";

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
    const expected = { assigned: 2, accredited: 1, enrolled: 2, overdue: 1, reinforcement: 1 };
    assert.deepEqual(countsOf(await countBy("courseId", { courseId: course.id }, now), course.id), expected);
    assert.deepEqual(await countAll({ courseId: course.id }, now), { ...expected, people: 2 });
    assert.deepEqual(countsOf(new Map(), "nadie"), { assigned: 0, accredited: 0, enrolled: 0, overdue: 0, reinforcement: 0 });
  });

  test("lo que alguien adelanta por su cuenta cuenta hasta que lo acredita o se lo piden", async () => {
    const [asked, extra] = [await app.course(), await app.course()];
    const [guard, boss] = [await app.user(), await app.user({ roles: ["ADMIN"] })];
    await app.enroll(guard.id, asked.id, { status: "COMPLETED", accreditedAt: past, assignedById: boss.id });
    const { id } = await app.enroll(guard.id, extra.id, { assignedById: guard.id });
    const mine = async () => {
      const counts = countsOf(await countBy("userId", { userId: guard.id }, now), guard.id);
      const people = (filter: "READY" | "NONE") =>
        app.prisma.user.count({ where: { AND: [{ id: guard.id }, trainingFilter(filter, now)] } });
      const all = await countAll({ userId: guard.id }, now);
      assert.deepEqual([all.assigned, all.accredited, all.enrolled], [counts.assigned, counts.accredited, counts.enrolled]);
      return [counts.accredited, counts.assigned, counts.enrolled, await people("READY")];
    };
    const ask = (request: { dueDays?: number; resume?: boolean }) =>
      transaction((tx) =>
        applyAssignments(tx, [{ userId: guard.id, courseId: extra.id, ...request }], { assignedById: boss.id, notify: false, now })
      );
    assert.deepEqual(await mine(), [1, 1, 2, 1]);

    // Ponerlo en pausa y retomarlo no lo vuelve obligatorio.
    await app.prisma.enrollment.update({ where: { id }, data: { status: "SUSPENDED", pauseReason: "MANUAL" } });
    await ask({ resume: true });
    assert.deepEqual(await mine(), [1, 1, 2, 1]);

    await app.prisma.enrollment.update({ where: { id }, data: { status: "COMPLETED", accreditedAt: past } });
    assert.deepEqual(await mine(), [2, 2, 2, 1]);

    await app.prisma.enrollment.update({ where: { id }, data: { status: "ACTIVE", accreditedAt: null } });
    await ask({ dueDays: 5 });
    assert.deepEqual(await mine(), [1, 2, 2, 0]);
    const taken = await app.prisma.enrollment.findUniqueOrThrow({ where: { id } });
    assert.deepEqual([taken.assignedById, taken.dueDays], [boss.id, 5]);
  });

  test("quien se asigna un curso junto con los demás sí lo debe", async () => {
    const [course, begun] = [await app.course(), await app.course()];
    const [boss, guard] = [await app.user({ roles: ["ADMIN", "STUDENT"] }), await app.user()];
    // Uno de los dos ya lo adelantaba por gusto.
    for (const person of [boss, guard]) {
      await app.enroll(person.id, begun.id, { assignedById: person.id });
    }
    await transaction((tx) =>
      applyAssignments(
        tx,
        [boss, guard].flatMap(({ id }) => [course, begun].map((item) => ({ userId: id, courseId: item.id, dueDays: null }))),
        { assignedById: boss.id, notify: false, now }
      )
    );
    for (const person of [boss, guard]) {
      const counts = countsOf(await countBy("userId", { userId: person.id }, now), person.id);
      assert.deepEqual([counts.assigned, counts.enrolled], [2, 2]);
    }
    const rows = await app.prisma.enrollment.findMany({ where: { courseId: { in: [course.id, begun.id] } } });
    assert.deepEqual(new Set(rows.map((row) => `${row.userId}:${row.assignedById}`)), new Set([`${boss.id}:null`, `${guard.id}:${boss.id}`]));
  });
}
