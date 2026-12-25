import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { renewEnrollment } from "./assignments.js";
import { DEFAULT_TEMPLATE } from "./certificate-template.js";
import { certificateHours, certificateSeal, issueCertificate, newFolio, readSnapshot } from "./issue-certificate.js";
import { certificateCards, certificateSelect } from "./views.js";

test("el folio lleva la fecha de México y las horas van de media en media", () => {
  assert.match(newFolio(new Date("2026-12-24T03:00:00Z")), /^TSC-20261223-[2-9A-HJKMNP-Z]{6}$/);
  assert.equal(certificateHours(null, 5400, 0), 1.5);
  assert.equal(certificateHours(null, null, 300), 0.5);
  assert.equal(certificateHours(8, 60, 60), 8);
  assert.equal(certificateHours(null, null, 0), null);
});

const app = await startApp();
if (app) {
  const { prisma } = app;
  const issue = (userId: string, courseId: string, issuedById: string | null, now = new Date()) =>
    prisma.$transaction((tx) => issueCertificate(tx, { userId, courseId, issuedById, now }));

  test("tres emisiones a la vez dejan una sola constancia y una sola vez los puntos", async () => {
    const person = await app.user();
    const course = await app.course();
    const results = await Promise.all([1, 2, 3].map(() => issue(person.id, course.id, null)));
    assert.deepEqual(results.map((item) => item.outcome).sort(), ["ALREADY", "ALREADY", "ISSUED"]);
    assert.equal(await prisma.certificate.count({ where: { userId: person.id } }), 1);
    assert.equal(await prisma.achievementEvent.count({ where: { userId: person.id } }), 1);
  });

  test("lo que dice queda congelado aunque después cambien el nombre, el curso, la plantilla o quien firma", async () => {
    const teacher = await app.user({ name: "Luz Mora", roles: ["TEACHER"], jobTitle: "Instructora" });
    const director = await prisma.signatory.create({ data: { name: "Raúl Vega", jobTitle: "Capital Humano" } });
    const person = await app.user({ name: "Ana Peña", employeeCode: "TSC-7" });
    const course = await app.course({ title: "Control de accesos", teacherId: teacher.id, certificateHours: 2, certificateValidityMonths: 12 });
    const design = { title: "Diplomado", legend: "Por concluir {{curso}}", backgroundAssetId: "fondo-1" };
    const template = await prisma.certificateTemplate.create({
      data: { name: "Diplomados", body: design, courseLinks: { create: { courseId: course.id } } }
    });
    await app.enroll(person.id, course.id, { status: "COMPLETED", scorePercent: 93.33 });
    const now = new Date("2026-12-23T18:00:00Z");
    const result = await issue(person.id, course.id, null, now);
    const { certificate } = result;

    await prisma.user.update({ where: { id: person.id }, data: { displayName: "Otro nombre" } });
    await prisma.course.update({ where: { id: course.id }, data: { title: "Otro curso" } });
    await prisma.signatory.delete({ where: { id: director.id } });
    await prisma.certificateTemplate.delete({ where: { id: template.id } });

    const stored = await prisma.certificate.findUniqueOrThrow({ where: { id: certificate.id } });
    const snapshot = readSnapshot(stored.snapshot)!;
    assert.deepEqual(snapshot, {
      format: 1,
      personName: "Ana Peña",
      employeeCode: "TSC-7",
      courseTitle: "Control de accesos",
      courseVersion: 1,
      hours: 2,
      topics: ["Clase 1", "Clase 2"],
      scorePercent: 93.33,
      instructorName: "Luz Mora",
      signatories: [
        { name: "Luz Mora", jobTitle: "Instructora", signatureAssetId: null },
        { name: "Raúl Vega", jobTitle: "Capital Humano", signatureAssetId: null }
      ],
      template: design
    });
    assert.equal(stored.validUntil?.toISOString(), "2027-12-24T05:59:59.999Z");
    assert.equal(certificateSeal({ ...stored, snapshot }), stored.seal);
    assert.notEqual(certificateSeal({ ...stored, snapshot: { ...snapshot, personName: "Ana Pena" } }), stored.seal);
  });

  test("salen todos los temas en su orden y todas las firmas: quien capacitó y los tres firmantes", async () => {
    const teacher = await app.user({ name: "Luz Mora", roles: ["TEACHER"] });
    await prisma.signatory.createMany({
      data: ["Uno", "Dos", "Tres"].map((name, position) => ({ name, jobTitle: "Dirección", position }))
    });
    const person = await app.user();
    const course = await app.course({ teacherId: teacher.id, lessons: 6 });
    const second = await prisma.courseModule.create({ data: { courseId: course.id, title: "Módulo 2", position: 2 } });
    await prisma.lesson.createMany({
      data: [1, 2, 3, 4].map((position) => ({ courseId: course.id, moduleId: second.id, title: `Práctica ${position}`, slug: `practica-${position}`, position }))
    });
    const { certificate } = await issue(person.id, course.id, null);
    const snapshot = readSnapshot(certificate.snapshot)!;
    assert.deepEqual(snapshot.topics, [
      ...[1, 2, 3, 4, 5, 6].map((position) => `Clase ${position}`),
      ...[1, 2, 3, 4].map((position) => `Práctica ${position}`)
    ]);
    assert.deepEqual(snapshot.signatories.map((item) => item.name), ["Luz Mora", "Uno", "Dos", "Tres"]);
    assert.deepEqual(snapshot.template, DEFAULT_TEMPLATE);
  });

  test("emitir mientras renueva certifica la vuelta que acreditó, y la nueva sale al terminar", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const person = await app.user();
    const course = await app.course();
    const enrollment = await app.enroll(person.id, course.id, { status: "COMPLETED", completedAt: new Date(), accreditedAt: new Date() });
    await prisma.$transaction((tx) =>
      renewEnrollment(tx, { enrollmentId: enrollment.id, reason: "Está por vencer", closedById: admin.id, now: new Date() })
    );
    assert.equal((await issue(person.id, course.id, admin.id)).certificate.cycle, 1);
    assert.equal((await issue(person.id, course.id, admin.id)).outcome, "ALREADY");
    await prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: "COMPLETED", completedAt: new Date() } });
    const renewed = await issue(person.id, course.id, null);
    assert.deepEqual([renewed.outcome, renewed.certificate.cycle], ["ISSUED", 2]);
    // Una pausa de después no le quita la vuelta que ya terminó.
    await prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: "SUSPENDED" } });
    assert.equal((await issue(person.id, course.id, admin.id)).certificate.cycle, 2);
  });

  test("una revocada no vuelve sola, y al emitir otra la vieja se queda revocada", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const person = await app.user();
    const course = await app.course();
    const first = await issue(person.id, course.id, null, new Date("2026-12-01T18:00:00Z"));
    await prisma.certificate.update({
      where: { id: first.certificate.id },
      data: { status: "REVOKED", revokedAt: new Date(), revokeReason: "Nombre equivocado" }
    });
    assert.equal((await issue(person.id, course.id, null)).outcome, "REVOKED_BEFORE");
    const second = await issue(person.id, course.id, admin.id);
    assert.equal(second.outcome, "ISSUED");
    assert.notEqual(second.certificate.folio, first.certificate.folio);

    const rows = await prisma.certificate.findMany({ where: { userId: person.id }, select: certificateSelect, orderBy: { issuedAt: "asc" } });
    const cards = await certificateCards(rows, new Date());
    assert.deepEqual(
      cards.map((card) => [card.id === first.certificate.id, card.status, card.current, card.revokeReason]),
      [
        [true, "REVOKED", false, "Nombre equivocado"],
        [false, "ISSUED", true, null]
      ]
    );
    // Los puntos del curso se dieron una vez.
    assert.equal(await prisma.achievementEvent.count({ where: { userId: person.id } }), 1);
  });

  test("ni la persona ni el curso se pueden borrar si ya hay constancia", async () => {
    const person = await app.user();
    const course = await app.course();
    await issue(person.id, course.id, null);
    await assert.rejects(prisma.user.delete({ where: { id: person.id } }));
    await assert.rejects(prisma.course.delete({ where: { id: course.id } }));
  });
}
