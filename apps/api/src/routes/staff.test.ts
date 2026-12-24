import assert from "node:assert/strict";
import { test } from "node:test";
import type { StaffRow } from "../contract.js";
import { startApp } from "../test/harness.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const root = await app.user({ name: "Raíz Prueba", roles: ["SUPERADMIN"] });
  const admin = await app.user({ name: "Ada Administra", roles: ["ADMIN"] });
  const names = (rows: StaffRow[]) => rows.map((row) => row.name).sort();
  const history = (targetId: string) =>
    prisma.auditEvent.findMany({ where: { targetId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { action: true, summary: true } });

  test("cada quien ve al personal que le toca, con sus cursos, servicios y evaluación", async () => {
    const teacher = await app.user({ name: "Inés Instruye", roles: ["TEACHER", "STUDENT"] });
    await app.user({ name: "Mixto Ambos", roles: ["ADMIN", "TEACHER"] });
    const guard = await app.user({ name: "Guardia Común" });
    const course = await app.course({ teacherId: teacher.id });
    await app.course({ teacherId: teacher.id, status: "ARCHIVED" });
    await app.service({ managerIds: [teacher.id] });
    const closed = await app.service({ managerIds: [teacher.id] });
    await prisma.service.update({ where: { id: closed.id }, data: { status: "ARCHIVED" } });

    assert.deepEqual(names((await app.as(root).get("/staff")).body), ["Ada Administra", "Inés Instruye", "Mixto Ambos", "Raíz Prueba"]);
    assert.deepEqual(names((await app.as(root).get("/staff?role=ADMIN")).body), ["Ada Administra", "Mixto Ambos", "Raíz Prueba"]);
    assert.deepEqual(names((await app.as(root).get("/staff?role=TEACHER")).body), ["Inés Instruye", "Mixto Ambos"]);
    assert.deepEqual(names((await app.as(admin).get("/staff")).body), ["Inés Instruye"]);
    assert.equal((await app.as(admin).get("/staff?role=ADMIN")).status, 403);
    assert.equal((await app.as(admin).get(`/staff/${root.id}`)).status, 404);
    assert.equal((await app.as(root).get(`/staff/${guard.id}`)).status, 404);
    for (const who of [teacher, guard]) {
      assert.equal((await app.as(who).get("/staff")).status, 403);
    }

    // Con pocas respuestas no hay promedio, para que nadie adivine quién contestó.
    const question = await prisma.surveyQuestion.create({ data: { prompt: "¿Explica claro?", kind: "RATING" } });
    const other = await prisma.surveyQuestion.create({ data: { prompt: "¿Llegó puntual?", kind: "YES_NO" } });
    const answer = async (value: number, { id: questionId } = question) => {
      const { id } = await app.user();
      await prisma.surveyResponse.create({
        data: { userId: id, courseId: course.id, instructorId: teacher.id, answers: { create: { questionId, value } } }
      });
    };
    await answer(5);
    await answer(4);
    // Tres evaluaciones, y solo dos traen calificación.
    await answer(1, other);
    const row = async () => (await app.as(admin).get(`/staff/${teacher.id}`)).body as StaffRow;
    assert.equal((await row()).survey, null);
    await answer(4);
    const seen = await row();
    assert.deepEqual([seen.courses, seen.services, seen.survey, seen.customized], [1, 1, { average: 4.3, responses: 4 }, false]);
    // Las mismas que dice su evaluación completa.
    const [summary] = (await app.as(admin).get(`/surveys/summary?instructorId=${teacher.id}`)).body;
    assert.deepEqual([summary.responses, summary.average], [4, 4.3]);
    assert.deepEqual(seen.roles, ["TEACHER", "STUDENT"]);

    const catalog = await app.as(teacher).get("/permissions");
    assert.equal(catalog.body.max, 15);
    assert.ok(catalog.body.items.length <= 15 && catalog.body.presets.length > 0);
    assert.equal((await app.as(guard).get("/permissions")).status, 403);
  });

  test("nadie da ni quita un permiso que no tiene, y el cambio vale de inmediato", async () => {
    const limited = await app.user({ name: "Lola Limitada", roles: ["ADMIN"], permissions: ["INSTRUCTORS_MANAGE", "PEOPLE_VIEW", "TRAINING_RELEASE"] });
    const teacher = await app.user({ name: "Tomás Enseña", roles: ["TEACHER"] });
    const save = async (who: typeof admin, permissions: string[] | null) => {
      const { status, body } = await app.as(who).put(`/staff/${teacher.id}/permissions`, { permissions });
      assert.equal(status, 200, JSON.stringify(body));
      return body as StaffRow;
    };
    const usual = ["COURSES_CREATE", "COURSES_PUBLISH", "ASSIGNMENTS_MANAGE", "TRAINING_RELEASE", "PEOPLE_VIEW", "ANNOUNCEMENTS_PUBLISH"];

    assert.deepEqual((await app.as(limited).get(`/staff/${teacher.id}`)).body.grantable, ["TRAINING_RELEASE", "PEOPLE_VIEW"]);
    // Guardar sin cambiar nada no los deja ajustados a mano ni se anota.
    assert.deepEqual([(await save(limited, usual)).customized, (await history(teacher.id)).length], [false, 0]);

    const changed = await save(limited, ["PEOPLE_VIEW", "COURSES_ALL", "AUDIT_VIEW"]);
    assert.deepEqual(changed.permissions, usual.filter((key) => key !== "TRAINING_RELEASE"));
    assert.equal(changed.customized, true);
    assert.deepEqual((await app.as(teacher).get("/me")).body.permissions, changed.permissions);

    // Uno exclusivo de administración no se le da a un instructor ni por el superadministrador.
    assert.deepEqual((await save(root, ["COURSES_ALL", "AUDIT_VIEW"])).permissions, ["COURSES_ALL"]);
    const partial = await save(limited, null);
    assert.deepEqual([partial.permissions, partial.customized], [["COURSES_ALL", "TRAINING_RELEASE", "PEOPLE_VIEW"], true]);
    const reset = await save(root, null);
    assert.deepEqual([reset.permissions, reset.customized], [usual, false]);
    const log = await history(teacher.id);
    assert.ok(log.every((item) => item.action === "USER_PERMISSIONS_CHANGED"));
    assert.equal(log.length, 4);
    assert.equal(log[0]!.summary, "Cambió lo que puede hacer Tomás Enseña. Le quitó: Reforzar y liberar exámenes.");
    assert.equal(log[2]!.summary, "Cambió lo que puede hacer Tomás Enseña. Le dio: Reforzar y liberar exámenes y Ver expedientes.");

    const second = await app.user({ roles: ["SUPERADMIN"] });
    assert.equal((await app.as(root).put(`/staff/${second.id}/permissions`, { permissions: [] })).status, 409);
    assert.equal((await app.as(root).put(`/staff/${root.id}/permissions`, { permissions: [] })).status, 403);
    assert.equal((await app.as(limited).put(`/staff/${admin.id}/permissions`, { permissions: [] })).status, 404);
    assert.equal((await app.as(root).put(`/staff/${teacher.id}/permissions`, { permissions: ["VOLAR"] })).status, 400);
    assert.deepEqual((await app.as(root).put(`/staff/${admin.id}/permissions`, { permissions: ["AUDIT_VIEW"] })).body.permissions, ["AUDIT_VIEW"]);
    assert.equal((await app.as(admin).get("/staff")).status, 403);
  });

  test("el superadministrador cierra las sesiones de alguien del personal", async () => {
    const teacher = await app.user({ name: "Celia Cierra", roles: ["TEACHER"] });
    assert.equal((await app.as(await app.user({ roles: ["ADMIN"] })).post(`/staff/${teacher.id}/close-sessions`)).status, 403);
    assert.equal((await app.as(root).post(`/staff/${root.id}/close-sessions`)).status, 403);
    assert.equal((await app.as(teacher).get("/me")).status, 200);
    assert.equal((await app.as(root).post(`/staff/${teacher.id}/close-sessions`)).status, 200);
    assert.equal((await app.as(teacher).get("/me")).status, 401);
    assert.deepEqual(await history(teacher.id), [{ action: "USER_SESSIONS_CLOSED", summary: "Cerró la sesión de Celia Cierra en todos sus equipos." }]);
  });
}
