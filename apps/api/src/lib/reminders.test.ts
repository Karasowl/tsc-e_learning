import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Prisma } from "@prisma/client";
import { startApp, type TestUser } from "../test/harness.js";
import { sendReminders } from "./reminders.js";
import { saveSettings } from "./settings.js";
import { endOfLocalDay, fromLocal } from "./time.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const now = fromLocal(2026, 12, 23, 12);
  const on = (day: number, hour = 12, minute = 0) => fromLocal(2026, 12, day, hour, minute);
  const due = (days: number) => ({ enrolledAt: on(1), expiresAt: endOfLocalDay(now, days) });
  const noticesOf = async (user: TestUser) =>
    (await prisma.notification.findMany({ where: { userId: user.id }, orderBy: [{ createdAt: "asc" }, { title: "asc" }] })).map(
      (notice) => `${notice.title} · ${notice.body} · ${notice.href}`
    );

  beforeEach(async () => {
    await prisma.enrollment.deleteMany();
    await prisma.notification.deleteMany();
    await prisma.notificationLog.deleteMany();
    await prisma.reminderLog.deleteMany();
  });

  test("recuerda el plazo una sola vez, y otra si se extiende", async () => {
    const [rondines, extintor] = [await app.course({ title: "Rondines" }), await app.course({ title: "Extintor" })];
    const old = await app.course({ title: "Viejo", status: "ARCHIVED" });
    const [ana, beto] = [await app.user({ name: "Ana" }), await app.user({ name: "Beto" })];
    await app.enroll(ana.id, rondines.id, due(5));
    await app.enroll(ana.id, extintor.id, due(5));
    const { id } = await app.enroll(beto.id, rondines.id, due(1));

    // A nadie de estos se le avisa. A los dos últimos, porque hoy mismo ya les dijeron la fecha.
    const cases: Array<Partial<Prisma.EnrollmentUncheckedCreateInput>> = [
      { status: "SUSPENDED" },
      { status: "COMPLETED", completedAt: now },
      { reinforcementPending: true },
      due(3),
      { courseId: old.id },
      { enrolledAt: on(23, 8) },
      { trainedAt: on(23, 8) }
    ];
    const gone = await app.user();
    const quiet = [gone, ...(await Promise.all(cases.map(() => app.user())))];
    await Promise.all(quiet.map((person, index) => app.enroll(person.id, rondines.id, { ...due(1), ...cases[index - 1] })));
    await prisma.user.update({ where: { id: gone.id }, data: { status: "DISABLED" } });

    const both = await Promise.all([sendReminders(now), sendReminders(now)]);
    assert.equal(both[0] + both[1], 3);
    assert.equal(await sendReminders(on(23, 21)), 0);
    assert.deepEqual(await noticesOf(ana), ["En 5 días se vence el plazo de 2 cursos · Rondines y Extintor. · /cursos"]);
    const first = `Mañana se vence el plazo de Rondines · Tienes hasta el 24 de diciembre de 2026 para acreditarlo. · /cursos/${rondines.id}`;
    assert.deepEqual(await noticesOf(beto), [first]);
    const ofQuiet = { userId: { in: quiet.map((person) => person.id) } };
    assert.equal(await prisma.notification.count({ where: ofQuiet }), 0);
    await prisma.enrollment.deleteMany({ where: ofQuiet });
    const mails = await prisma.notificationLog.findMany({ orderBy: { userId: "asc" } });
    assert.deepEqual(mails.map((mail) => [mail.eventType, mail.status]), [["DEADLINE_SOON", "PENDING"], ["DEADLINE_SOON", "PENDING"]]);

    // Le dan tres días más: se le recuerda la fecha nueva cuando toca, no la de antes.
    await prisma.enrollment.update({ where: { id }, data: due(4) });
    assert.equal(await sendReminders(on(23, 13)), 0);
    assert.equal(await sendReminders(on(26)), 1);
    assert.deepEqual(await noticesOf(beto), [
      first,
      `Mañana se vence el plazo de Rondines · Tienes hasta el 27 de diciembre de 2026 para acreditarlo. · /cursos/${rondines.id}`
    ]);
  });

  test("de lo que se acaba de vencer se entera la persona y TSC, y de lo de hace meses nadie", async () => {
    const teacher = await app.user({ name: "Instructora", roles: ["TEACHER"] });
    const boss = await app.user({ name: "Administración", roles: ["ADMIN"] });
    const course = await app.course({ title: "Rondines", teacherId: teacher.id });
    await prisma.notificationRule.create({ data: { eventType: "DEADLINE_MISSED", recipients: ["rh@pruebas.local"], subject: "Vencido" } });
    const [ana, beto, waiting] = [await app.user({ name: "Ana" }), await app.user({ name: "Beto" }), await app.user()];
    await app.enroll(ana.id, course.id, due(-1));
    await app.enroll(beto.id, course.id, { ...due(-2), status: "EXPIRED" });
    await app.enroll(waiting.id, course.id, { ...due(-1), reinforcementPending: true });
    const forgotten = await Promise.all(Array.from({ length: 5 }, () => app.user()));
    await Promise.all(forgotten.map((person, index) => app.enroll(person.id, course.id, due(-4 - index * 30))));

    // De madrugada nadie quiere un correo: salen al abrir el día.
    assert.equal(await sendReminders(on(23, 0, 10)), 0);
    assert.equal(await sendReminders(on(23, 7)), 2);
    assert.equal(await sendReminders(on(23, 7, 15)), 0);
    assert.deepEqual(await noticesOf(ana), [
      `Se pasó el plazo de Rondines · Todavía lo puedes terminar. Hazlo cuanto antes. · /cursos/${course.id}`
    ]);
    const digest = "2 personas se pasaron del plazo · Beto y Ana. · /gestion/asignaciones?status=OVERDUE";
    assert.deepEqual([await noticesOf(teacher), await noticesOf(boss)], [[digest], [digest]]);
    const staff = await prisma.notificationLog.findMany({ where: { userId: null } });
    assert.deepEqual(staff.map((mail) => mail.sentTo), [["rh@pruebas.local"]]);
    assert.equal(await prisma.notification.count(), 4);
  });

  test("avisa de la acreditación por vencer cuando ya se puede renovar", async () => {
    const course = await app.course({ title: "Primeros auxilios" });
    const accredited = (days: number, status: "COMPLETED" | "ACTIVE" = "COMPLETED") => ({
      status,
      accreditedAt: fromLocal(2026, 1, 10),
      accreditedUntil: endOfLocalDay(now, days)
    });
    const [ana, renewing, later, expired] = [await app.user(), await app.user(), await app.user(), await app.user()];
    await app.enroll(ana.id, course.id, accredited(30));
    await app.enroll(renewing.id, course.id, accredited(10, "ACTIVE"));
    await app.enroll(later.id, course.id, accredited(31));
    await app.enroll(expired.id, course.id, accredited(-1));

    assert.equal(await sendReminders(now), 1);
    assert.deepEqual(await noticesOf(ana), [
      `Tu acreditación de Primeros auxilios está por vencer · Vale hasta el 22 de enero de 2027. Ya la puedes renovar. · /cursos/${course.id}`
    ]);
    // Al otro día le toca a la siguiente, y a la primera no se le repite.
    assert.equal(await sendReminders(on(24)), 1);
    assert.equal((await noticesOf(later)).length, 1);

    // Si TSC decide avisar con más tiempo, tampoco se repite.
    const boss = await app.user({ roles: ["SUPERADMIN"] });
    await saveSettings("certificates", { expiringDays: 60, showScore: true }, boss.id);
    assert.equal(await sendReminders(on(24, 13)), 0);
  });

  test("una vez al día quita lo viejo que ya se leyó, sin olvidar de qué ya avisó", async () => {
    const person = await app.user();
    const longAgo = fromLocal(2026, 6, 1);
    const notice = (title: string, data: object) => ({ userId: person.id, kind: "SYSTEM", title, createdAt: longAgo, ...data });
    await prisma.notification.createMany({
      data: [
        notice("Leído viejo", { readAt: longAgo }),
        notice("Sin leer", {}),
        notice("Anuncio leído", { readAt: longAgo, linkType: "announcement", linkId: "uno" }),
        notice("Leído nuevo", { readAt: now, createdAt: now })
      ]
    });
    const log = { eventType: "QUIZ_PASSED", payload: {}, status: "SENT" } as const;
    await prisma.notificationLog.createMany({ data: [{ ...log, createdAt: longAgo }, { ...log, createdAt: now }] });
    await prisma.reminderLog.createMany({
      data: [
        { key: "caduca:reciente:2026-12-30", createdAt: longAgo },
        { key: "caduca:olvidada:2025-12-01", createdAt: fromLocal(2025, 11, 1) }
      ]
    });

    await sendReminders(on(23, 0, 5));
    const left = await prisma.notification.findMany({ orderBy: { title: "asc" } });
    assert.deepEqual(left.map((row) => row.title), ["Anuncio leído", "Leído nuevo", "Sin leer"]);
    assert.equal(await prisma.notificationLog.count(), 1);
    assert.deepEqual((await prisma.reminderLog.findMany({ orderBy: { key: "asc" } })).map((row) => row.key), [
      "caduca:reciente:2026-12-30",
      "limpieza:2026-12-23"
    ]);
  });
}
