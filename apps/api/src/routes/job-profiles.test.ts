import assert from "node:assert/strict";
import { test } from "node:test";
import type { JobProfile, ProfileReadiness } from "../contract.js";
import { startApp } from "../test/harness.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const admin = await app.user({ name: "Ada Administra", roles: ["ADMIN"] });
  const create = async (input: object) => {
    const { status, body } = await app.as(admin).post("/job-profiles", { level: 1, courseIds: [], ...input });
    assert.equal(status, 201, JSON.stringify(body));
    return body as JobProfile;
  };
  const history = (targetId: string) =>
    prisma.auditEvent.findMany({ where: { targetId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { summary: true } });
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000);

  test("los puestos se ordenan por nivel, no se repiten y no se borran con gente dentro", async () => {
    const course = await app.course({ title: "Control de accesos" });
    const archived = await app.course({ title: "Curso viejo", status: "ARCHIVED" });
    const boss = await create({ name: "Jefe de turno", level: 3 });
    const guard = await create({ name: "  Guardia   básico ", level: 1, description: " ", courseIds: [course.id, course.id] });
    assert.deepEqual([guard.name, guard.description, guard.active, guard.courses.map((item) => item.title)], ["Guardia básico", null, true, ["Control de accesos"]]);

    const send = (input: object) => app.as(admin).post("/job-profiles", { name: "Otro puesto", level: 2, courseIds: [], ...input });
    const repeated = await send({ name: "GUARDIA BASICO" });
    assert.deepEqual([repeated.status, repeated.body.code, repeated.body.fields.name], [409, "DUPLICATE", "Ya hay un puesto con ese nombre."]);
    assert.ok((await send({ courseIds: ["no-existe"] })).body.fields.courseIds);
    assert.match((await send({ courseIds: [archived.id] })).body.error, /Curso viejo está archivado/);
    assert.ok((await send({ level: 101 })).body.fields.level);
    const twice = await Promise.all([send({ name: "Supervisor" }), send({ name: "supervisor" })]);
    assert.deepEqual(twice.map((answer) => answer.status).sort(), [201, 409]);

    const [active, disabled] = [await app.user({ jobProfileId: guard.id }), await app.user({ jobProfileId: guard.id, status: "DISABLED" })];
    const teacher = await app.user({ roles: ["TEACHER"] });
    const list = (await app.as(teacher).get("/job-profiles")).body as JobProfile[];
    assert.deepEqual(list.map((item) => item.name.toLowerCase()), ["guardia básico", "supervisor", "jefe de turno"]);
    assert.equal(list[0]!.people, 1);
    assert.equal((await app.as(teacher).post("/job-profiles", {})).status, 403);
    assert.equal((await app.as(active).get("/job-profiles")).status, 403);

    const refused = await app.as(admin).delete(`/job-profiles/${guard.id}`);
    assert.deepEqual([refused.status, refused.body.code], [409, "IN_USE"]);
    assert.match(refused.body.error, /^2 personas tienen este puesto, contando 1 suspendida\./);
    await prisma.user.updateMany({ where: { id: { in: [active.id, disabled.id] } }, data: { jobProfileId: boss.id } });
    assert.equal((await app.as(admin).delete(`/job-profiles/${guard.id}`)).status, 200);
    assert.equal((await app.as(admin).delete(`/job-profiles/${guard.id}`)).status, 404);
    assert.deepEqual(await history(guard.id), [
      { summary: "Dio de alta el puesto Guardia básico, nivel 1. Pide Control de accesos." },
      { summary: "Eliminó el puesto Guardia básico, que no tenía nadie." }
    ]);
  });

  test("cambiar un puesto pone al día a su gente, y cambiarle el nombre no le quita cursos a nadie", async () => {
    const [base, extra, onSite] = [await app.course({ title: "Base" }), await app.course({ title: "Extra" }), await app.course({ title: "Del sitio" })];
    const profile = await create({ name: "Rondinero", level: 5, courseIds: [base.id] });
    const service = await app.service();
    await prisma.serviceCourse.create({ data: { serviceId: service.id, courseId: onSite.id, positions: ["Chofer", "rondinero"] } });
    const guard = (await app.as(admin).post("/people", { name: "Rosa Rondín", phone: "5570000001", jobProfileId: profile.id, serviceId: service.id })).body.person;
    const placed = (await app.as(admin).post("/people", { name: "Raúl Rondín", phone: "5570000002", serviceId: service.id, position: "Rondinero" })).body.person;
    await app.user({ jobProfileId: profile.id, status: "DISABLED" });
    const active = async (userId: string) => {
      const rows = await prisma.enrollment.findMany({ where: { userId, status: "ACTIVE" }, select: { course: { select: { title: true } } } });
      return rows.map((row) => row.course.title).sort();
    };
    assert.deepEqual([await active(guard.id), await active(placed.id)], [["Base", "Del sitio"], ["Del sitio"]]);

    // Antes de guardar se sabe a cuántos les llega: Rosa ya tiene Base, y la suspendida no cuenta.
    const reach = async (...ids: string[]) => (await app.as(admin).get(`/job-profiles/${profile.id}/reach?courseIds=${ids.join(",")}`)).body;
    assert.deepEqual(await reach(base.id), { people: 1, receive: 0 });
    assert.deepEqual(await reach(base.id, extra.id), { people: 1, receive: 1 });
    assert.equal((await app.as(await app.user({ roles: ["TEACHER"] })).get(`/job-profiles/${profile.id}/reach`)).status, 403);

    const input = { name: "Rondinero nocturno", level: 5, courseIds: [extra.id, base.id] };
    const saved = await app.as(admin).put(`/job-profiles/${profile.id}`, input);
    assert.deepEqual([saved.status, saved.body.courses.map((item: { title: string }) => item.title)], [200, ["Extra", "Base"]]);
    assert.deepEqual([await active(guard.id), await active(placed.id)], [["Base", "Del sitio", "Extra"], ["Del sitio"]]);
    assert.deepEqual((await prisma.serviceCourse.findFirstOrThrow({ where: { serviceId: service.id } })).positions, ["Chofer", "Rondinero nocturno"]);
    assert.equal((await app.as(admin).get(`/people/${placed.id}`)).body.person.service.position, "Rondinero nocturno");

    // La siguiente vez que se les pone al día siguen con lo suyo, y guardar igual no se anota.
    assert.equal((await app.as(admin).put(`/job-profiles/${profile.id}`, input)).status, 200);
    assert.deepEqual([await active(guard.id), await active(placed.id)], [["Base", "Del sitio", "Extra"], ["Del sitio"]]);
    assert.deepEqual((await history(profile.id)).slice(1), [
      {
        summary:
          "Cambió el puesto Rondinero. Nombre: antes Rondinero, ahora Rondinero nocturno. Cursos: antes Base, ahora Extra y Base. Con ese puesto: 1 persona."
      }
    ]);
    assert.equal((await app.as(admin).put("/job-profiles/no-existe", input)).status, 404);
  });

  test("la gente lista para un puesto sale de la más lista a la menos, solo del alcance de quien pregunta", async () => {
    const [one, two, draft] = [await app.course({ title: "Uno" }), await app.course({ title: "Dos" }), await app.course({ title: "Sin publicar", status: "DRAFT" })];
    const lower = await create({ name: "Escalón bajo", level: 20 });
    const far = await create({ name: "Escalón lejano", level: 10 });
    const target = await create({ name: "Escalón alto", level: 21, courseIds: [one.id, two.id, draft.id] });
    const teacher = await app.user({ name: "Inés Instruye", roles: ["TEACHER"] });
    const service = await app.service({ name: "Caseta Sur", managerIds: [teacher.id] });
    const add = async (name: string, jobProfileId: string, courses: Array<[string, number]>, extra = {}) => {
      const user = await app.user({ name, jobProfileId, ...extra });
      for (const [courseId, scorePercent] of courses) {
        await app.enroll(user.id, courseId, { status: "COMPLETED", progressPercent: 100, scorePercent, completedAt: day(-1), accreditedAt: day(-1) });
      }
      return user;
    };
    await add("Ana Lista", lower.id, [[one.id, 80], [two.id, 80]]);
    const middle = await add("Bruno Medio", lower.id, [[one.id, 85]]);
    await app.enroll(middle.id, two.id);
    const best = await add("Carla Medio", target.id, [[one.id, 95]]);
    await add("Dora Nada", lower.id, []);
    await add("Elsa Lejana", far.id, [[one.id, 100], [two.id, 100]]);
    await add("Fidel Baja", lower.id, [[one.id, 100], [two.id, 100]], { status: "DISABLED" });
    await prisma.serviceAssignment.create({ data: { userId: best.id, serviceId: service.id } });

    const people = async (who = admin) => (await app.as(who).get(`/job-profiles/${target.id}/people`)).body as ProfileReadiness[];
    const rows = await people();
    assert.deepEqual(rows.map((row) => [row.name, row.done, row.total, row.averageScore]), [
      ["Ana Lista", 2, 2, 80],
      ["Carla Medio", 1, 2, 95],
      ["Bruno Medio", 1, 2, 85],
      ["Dora Nada", 0, 2, null]
    ]);
    assert.deepEqual([rows[1]!.currentProfile, rows[1]!.serviceName], ["Escalón alto", "Caseta Sur"]);
    const missing = (row: ProfileReadiness) => row.missing.map((course) => [course.title, course.assigned]);
    assert.deepEqual(rows.slice(1, 3).map(missing), [[["Dos", false]], [["Dos", true]]]);
    assert.deepEqual((await people(teacher)).map((row) => row.name), ["Carla Medio"]);

    // Al primer nivel se llega sin tener puesto.
    await app.user({ name: "Gema Sin Puesto" });
    await app.user({ name: "Hugo Instruye", roles: ["STUDENT", "TEACHER"] });
    await prisma.jobProfile.deleteMany({ where: { users: { none: {} } } });
    await prisma.jobProfile.updateMany({ where: { id: { not: far.id } }, data: { level: 90 } });
    const first = (await app.as(admin).get(`/job-profiles/${far.id}/people`)).body as ProfileReadiness[];
    assert.deepEqual(first.map((row) => row.name), ["Elsa Lejana", "Gema Sin Puesto"]);
  });
}
