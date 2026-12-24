import assert from "node:assert/strict";
import { test } from "node:test";
import type { AuthContext } from "./auth.js";
import { startApp } from "../test/harness.js";
import { announcementAudience, announcementsFor } from "./announcements.js";
import { courseChecklists, pendingCount, questionProblem } from "./course-check.js";
import { issueCertificate } from "./issue-certificate.js";
import { averageScore, averageScoreBy, jobPath, personStats } from "./person-progress.js";
import { clientRows, courseAdminRows, serviceRows } from "./rows.js";
import { instructorRatings, starAverage } from "./survey-results.js";
import { systemStatus } from "./system-status.js";

test("una pregunta incompleta dice qué le falta", () => {
  const option = (label: string, isCorrect = false, gapMatch: string | null = null) => ({ label, isCorrect, gapMatch });
  const problem = (type: Parameters<typeof questionProblem>[0]["type"], options: ReturnType<typeof option>[], prompt = "¿Qué haces?") =>
    questionProblem({ type, prompt, points: 1, options });

  assert.equal(problem("SINGLE_CHOICE", [option("Sí", true), option("No")]), null);
  assert.match(problem("SINGLE_CHOICE", [option("Sí"), option("No")])!, /correcta/);
  assert.match(problem("SINGLE_CHOICE", [option("Sí", true), option("sí ")])!, /iguales/);
  assert.match(problem("SINGLE_CHOICE", [option("Sí", true), option("No", true)])!, /Solo una/);
  assert.equal(problem("MULTIPLE_CHOICE", [option("A", true), option("B", true), option("C")]), null);
  assert.match(problem("TRUE_FALSE", [option("Verdadero", true)])!, /dos opciones/);
  assert.match(problem("SHORT_TEXT", [])!, /al menos una respuesta/);
  assert.equal(problem("FILL_IN_THE_BLANK", [option("central"), option("radio")], "Avisa a la ___ por ___"), null);
  assert.match(problem("FILL_IN_THE_BLANK", [option("central")], "Avisa a la ___ por ___")!, /2 espacios y 1 respuesta/);
  assert.match(problem("MATCHING", [option("A", false, "1"), option("B")])!, /incompleta/);
  assert.match(problem("ORDERING", [option("Uno"), option("Dos"), option("uno")])!, /iguales/);
  assert.match(questionProblem({ type: "SHORT_TEXT", prompt: "<p> </p>", points: 1, options: [option("x")] })!, /Escribe la pregunta/);
  assert.match(questionProblem({ type: "SHORT_TEXT", prompt: "Di algo", points: 0, options: [option("x")] })!, /0 puntos/);
});

const app = await startApp();
if (app) {
  const now = new Date();
  const asAdmin: AuthContext = { userId: "nadie", displayName: "Admin", roles: ["ADMIN"], permissions: new Set() };

  test("la lista de pendientes separa lo obligatorio de lo recomendado", async () => {
    const course = await app.course({ lessons: 2, status: "DRAFT" });
    const quiz = await app.quiz(course.id, { questions: 1 });
    await app.prisma.lesson.update({ where: { id: course.lessonIds[1]! }, data: { body: "<p></p>" } });
    let list = (await courseChecklists([course.id])).get(course.id)!;
    assert.equal(pendingCount(list), 1);
    assert.equal(list[0]?.target, `lesson:${course.lessonIds[1]}`);
    assert.ok(list.some((item) => item.key === "cover" && !item.required && !item.done));

    // Con un documento ya no está vacía. Y una pregunta sin respuesta correcta sí estorba.
    await app.prisma.asset.create({ data: { lessonId: course.lessonIds[1]!, title: "Manual", storageKey: "x" } });
    await app.prisma.questionOption.updateMany({ where: { questionId: quiz.questionIds[0]! }, data: { isCorrect: false } });
    list = (await courseChecklists([course.id])).get(course.id)!;
    assert.deepEqual(
      list.filter((item) => item.required && !item.done).map((item) => item.target),
      [`quiz:${quiz.id}`]
    );
    // Un examen en borrador se publica junto con el curso: también tiene que estar completo.
    const pending = async () => pendingCount((await courseChecklists([course.id])).get(course.id));
    await app.prisma.quiz.update({ where: { id: quiz.id }, data: { status: "DRAFT" } });
    assert.equal(await pending(), 1);
    // Con el curso ya publicado no lo ve nadie, y puede esperar.
    await app.prisma.course.update({ where: { id: course.id }, data: { status: "PUBLISHED" } });
    assert.equal(await pending(), 0);
  });

  test("cursos, servicios y clientes cuentan lo mismo", async () => {
    const manager = await app.user({ name: "Responsable", roles: ["TEACHER"] });
    const course = await app.course({ teacherId: manager.id });
    const service = await app.service({ managerIds: [manager.id], courseIds: [course.id] });
    const [ready, late] = [await app.user(), await app.user()];
    for (const person of [ready, late]) {
      await app.prisma.serviceAssignment.create({ data: { userId: person.id, serviceId: service.id } });
    }
    await app.enroll(ready.id, course.id, { status: "COMPLETED", completedAt: now, accreditedAt: now, scorePercent: 95 });
    await app.enroll(late.id, course.id, { lastScorePercent: 60 });

    const [row] = await serviceRows({ id: service.id }, now);
    assert.deepEqual([row!.people, row!.ready, row!.compliance.percent, row!.siteOrders], [2, 1, 50, "MISSING"]);
    assert.equal(row!.managers[0]?.name, "Responsable");
    const [client] = await clientRows({ id: service.clientId }, now);
    assert.deepEqual([client!.services, client!.people, client!.compliance.percent, client!.compliance.light], [1, 2, 50, "RED"]);
    const [listed] = await courseAdminRows(asAdmin, { where: { id: course.id }, now });
    assert.deepEqual([listed!.people, listed!.compliance.accredited, listed!.serviceNames, listed!.lessons], [2, 1, [service.name], 2]);
    assert.equal(listed!.canEdit, false);

    // El que no ha acreditado cuenta con la calificación de su último intento.
    assert.equal(await averageScore({ courseId: course.id }), 77.5);
    assert.equal((await averageScoreBy("userId", { courseId: course.id })).get(late.id), 60);
    assert.equal(await averageScore({ courseId: "otro" }), null);
  });

  test("la ruta de puestos dice qué sigue y qué falta", async () => {
    const [basic, lead] = [await app.course({ title: "Básico" }), await app.course({ title: "Mando" })];
    const guard = await app.prisma.jobProfile.create({ data: { name: "Guardia", level: 1, courses: { create: [{ courseId: basic.id }] } } });
    await app.prisma.jobProfile.create({ data: { name: "Jefe de turno", level: 2, courses: { create: [{ courseId: basic.id }, { courseId: lead.id }] } } });
    await app.prisma.jobProfile.create({ data: { name: "Jefe de servicio", level: 3 } });
    const person = await app.user({ jobProfileId: guard.id });
    await app.enroll(person.id, basic.id, { status: "COMPLETED", completedAt: now, accreditedAt: now, scorePercent: 90 });

    const path = await jobPath(person.id, now);
    assert.deepEqual(path.map((step) => [step.name, step.state, step.done, step.total]), [
      ["Guardia", "CURRENT", 1, 1],
      ["Jefe de turno", "NEXT", 1, 2],
      ["Jefe de servicio", "LATER", 0, 0]
    ]);
    const stats = await personStats(person.id, now);
    assert.deepEqual([stats.accredited, stats.averageScore, stats.rank.name], [1, 90, "Aspirante"]);

    const newcomer = await app.user();
    assert.equal((await jobPath(newcomer.id, now))[0]?.state, "NEXT");
  });

  test("un anuncio le llega a quien lo puede leer, ni más ni menos", async () => {
    const teacher = await app.user({ roles: ["TEACHER"] });
    const [inside, paused, outside] = [await app.user(), await app.user(), await app.user()];
    const course = await app.course({ teacherId: teacher.id });
    await app.enroll(inside.id, course.id);
    await app.enroll(paused.id, course.id, { status: "SUSPENDED" });
    await app.prisma.announcement.create({ data: { scope: "COURSE", courseId: course.id, title: "Aviso", body: "Texto", publishedAt: now } });
    await app.prisma.announcement.create({ data: { scope: "GLOBAL", title: "Borrador", body: "Texto" } });

    const audience = await announcementAudience(app.prisma, { scope: "COURSE", courseId: course.id, serviceId: null });
    assert.deepEqual(new Set(audience), new Set([teacher.id, inside.id]));
    for (const person of [teacher, inside, paused, outside]) {
      const mine = (await announcementsFor(person.id)).length;
      assert.equal(mine === 1, audience.includes(person.id));
    }
  });

  test("con pocas respuestas no se enseña la evaluación del instructor", async () => {
    const teacher = await app.user({ roles: ["TEACHER"] });
    const course = await app.course({ teacherId: teacher.id });
    const question = await app.prisma.surveyQuestion.create({ data: { prompt: "¿Explicó con claridad?" } });
    const respond = (value: number | null) =>
      app.prisma.surveyResponse.create({
        data: { courseId: course.id, instructorId: teacher.id, ...(value === null ? {} : { answers: { create: [{ questionId: question.id, value }] } }) }
      });
    await respond(5);
    await respond(4);
    await respond(null);
    assert.equal((await instructorRatings()).has(teacher.id), false);
    await respond(5);
    assert.deepEqual((await instructorRatings([teacher.id])).get(teacher.id), { average: 4.7, responses: 3 });
  });

  test("un 5 cerrado solo sale si todas las calificaciones fueron de 5", () => {
    const almost = [...Array<number>(29).fill(5), 4];
    assert.deepEqual([starAverage(almost), starAverage([5, 5]), starAverage([4, 5, 5]), starAverage([1])], [4.9, 5, 4.7, 1]);
  });

  test("el estado de la plataforma se calcula sin correo ni avisos configurados", async () => {
    const status = await systemStatus();
    assert.deepEqual([status.email.ready, status.push.ready, status.email.lastSentAt], [false, false, null]);
    assert.ok(status.people.active > 0);
  });

  test("se nota si alguien cambia una constancia por fuera de la app", async () => {
    const guard = await app.user({ name: "Ana Peña" });
    const course = await app.course();
    const issue = () =>
      app.prisma.$transaction((tx) => issueCertificate(tx, { userId: guard.id, courseId: course.id, issuedById: null, now }));
    const { certificate } = await issue();
    assert.deepEqual((await systemStatus()).certificates, { issued: 1, altered: 0 });
    const snapshot = { ...(certificate.snapshot as object), personName: "Otra Persona" };
    await app.prisma.certificate.update({ where: { id: certificate.id }, data: { snapshot } });
    assert.deepEqual((await systemStatus()).certificates, { issued: 1, altered: 1 });
  });
}
