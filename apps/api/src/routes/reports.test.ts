import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import type { TrainingReport } from "../contract.js";
import { localDayKey } from "../lib/time.js";
import { startApp, type ApiResponse } from "../test/harness.js";

const DAY = 86_400_000;

async function readExcel(response: ApiResponse) {
  assert.equal(response.status, 200);
  const book = new ExcelJS.Workbook();
  // @ts-expect-error exceljs todavía describe el Buffer de antes de Node 22.
  await book.xlsx.load(response.raw);
  const sheet = book.worksheets[0]!;
  const labels = (sheet.getRow(1).values as string[]).slice(1);
  const rows = Array.from({ length: sheet.rowCount - 1 }, (_, index) =>
    Object.fromEntries(labels.map((label, at) => [label, sheet.getRow(index + 2).getCell(at + 1).value]))
  );
  const facts = new Map<string, unknown>();
  book.worksheets[1]?.eachRow((row) => facts.set(String(row.getCell(1).value), row.getCell(2).value));
  return { sheet, labels, rows, facts };
}

const app = await startApp();
if (app) {
  const { prisma } = app;
  const now = new Date();
  const at = (days: number) => new Date(now.getTime() + days * DAY);

  test("la pantalla y el Excel cuentan lo mismo con los mismos filtros", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const teacher = await app.user({ name: "Instructora Vega", roles: ["TEACHER"] });
    const log = await app.course({ title: "Bitácora", teacherId: teacher.id });
    const old = await app.course({ title: "Rondines de antes", status: "ARCHIVED" });
    const tower = await app.service({ name: "Torre Azul", clientName: "Cliente Azul" });

    const ana = await app.user({ name: "Ana López", employeeCode: "0042" });
    const beto = await app.user({ name: "=1+1 Beto" });
    const carla = await app.user({ name: "Carla Ruiz" });
    const dora = await app.user({ name: "Dora Paz" });
    const gone = await app.user({ name: "Elías Baja", status: "DISABLED" });
    await prisma.serviceAssignment.createMany({ data: [ana, beto].map((person) => ({ userId: person.id, serviceId: tower.id })) });

    // Terminó el 30 de noviembre a las 11:30 de la noche en México, que en Londres ya es diciembre.
    const finished = new Date("2026-12-01T05:30:00.000Z");
    await app.enroll(ana.id, log.id, {
      status: "COMPLETED",
      progressPercent: 100,
      enrolledAt: new Date("2026-11-10T18:00:00.000Z"),
      completedAt: finished,
      accreditedAt: finished,
      scorePercent: 96.66,
      lastScorePercent: 96.66
    });
    await prisma.certificate.create({
      data: { userId: ana.id, courseId: log.id, folio: "TSC-AAA", verificationCode: "AAA", pdfStorageKey: "", status: "REVOKED" }
    });
    await app.enroll(ana.id, old.id, { status: "COMPLETED", completedAt: at(-1), scorePercent: 90 });
    await app.enroll(beto.id, log.id, { expiresAt: at(-2), lastScorePercent: 40, reinforcementPending: true });
    await app.enroll(carla.id, log.id, { expiresAt: at(-2) });
    await app.enroll(dora.id, log.id, { status: "SUSPENDED" });
    await app.enroll(gone.id, log.id);

    const report = async (query = "") => {
      const response = await app.as(admin).get(`/reports/training${query}`);
      assert.equal(response.status, 200, JSON.stringify(response.body));
      return response.body as TrainingReport;
    };

    const all = await report();
    assert.equal(all.total, 5);
    assert.deepEqual(all.summary, {
      assigned: 4,
      accredited: 2,
      percent: 50,
      light: "RED",
      // Tres personas con cuatro cursos: no es lo mismo.
      people: 3,
      ahead: 0,
      overdue: 2,
      reinforcement: 1,
      averageScore: 75.5
    });
    assert.deepEqual(all.counts, {
      NOT_STARTED: 0,
      IN_PROGRESS: 0,
      WAITING_SESSION: 0,
      REINFORCEMENT: 1,
      OVERDUE: 1,
      COMPLETED: 2,
      EXPIRED: 0,
      SUSPENDED: 1
    });

    // Con un estado, la lista y las cifras se recortan. Los conteos siguen siendo de todo.
    const overdue = await report("?status=OVERDUE");
    assert.deepEqual([overdue.total, overdue.summary.assigned, overdue.summary.people], [1, 1, 1]);
    assert.deepEqual(overdue.counts, all.counts);

    // Sin acentos ni mayúsculas, por persona o por curso.
    assert.deepEqual((await report("?search=LOPEZ")).items.map((row) => row.course.title), ["Bitácora", "Rondines de antes"]);
    assert.equal((await report("?search=bitacora")).total, 4);
    assert.equal((await report(`?serviceId=${tower.id}`)).total, 3);
    assert.equal((await report(`?clientId=${tower.clientId}&status=REINFORCEMENT`)).total, 1);
    assert.equal((await report(`?teacherId=${teacher.id}`)).total, 4);

    // El día es el de México, el del final completo.
    assert.deepEqual((await report("?from=2026-11-01&to=2026-11-30")).items.map((row) => row.person.name), ["Ana López"]);
    assert.equal((await report(`?from=2026-12-01&to=2026-12-01&search=lopez&courseId=${log.id}`)).total, 0);
    assert.equal((await app.as(admin).get("/reports/training?from=2026-12-02&to=2026-12-01")).status, 400);
    assert.equal((await app.as(admin).get("/reports/training?from=2026-02-31")).status, 400);

    // Ninguna persona se repite ni se pierde al cambiar de página.
    const pages = await Promise.all([1, 2, 3].map((page) => report(`?pageSize=2&page=${page}`)));
    assert.deepEqual(pages.flatMap((page) => page.items.map((row) => row.id)), all.items.map((row) => row.id));

    const file = await app.as(admin).get(`/reports/training/export.xlsx?courseId=${log.id}`);
    const today = localDayKey(new Date());
    assert.equal(
      file.headers["content-disposition"],
      `attachment; filename="Reporte de capacitacion ${today}.xlsx"; filename*=UTF-8''Reporte%20de%20capacitaci%C3%B3n%20${today}.xlsx`
    );
    assert.equal(file.headers["content-type"], "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const { sheet, rows, facts } = await readExcel(file);
    assert.deepEqual(
      rows.map((row) => row.Colaborador),
      (await report(`?courseId=${log.id}`)).items.map((row) => row.person.name)
    );
    const row = rows.find((item) => item.Colaborador === "Ana López")!;
    assert.equal(row["Número de empleado"], "0042");
    assert.equal(row.Calificación, 0.966);
    assert.deepEqual(row.Acreditado, new Date("2026-11-30T00:00:00.000Z"));
    assert.equal(row.Constancia, "Revocada");
    assert.equal(row.Servicio, "Torre Azul");
    assert.equal(typeof rows.find((item) => item.Colaborador === "=1+1 Beto")?.Colaborador, "string");
    assert.equal(sheet.views[0]?.state, "frozen");
    assert.equal(sheet.autoFilter, "A1:Q5");
    assert.equal(facts.get("Curso"), "Bitácora");
    assert.equal(facts.get("Colaboradores"), 3);
    assert.equal(facts.get("Cursos asignados"), 3);
    assert.equal(facts.get("Cumplimiento"), 0.33);

    const event = await prisma.auditEvent.findFirstOrThrow({ where: { action: "REPORT_EXPORTED" } });
    assert.equal(event.actorId, admin.id);
    assert.equal(event.summary, "Descargó el reporte de capacitación con 4 renglones. Curso: Bitácora.");
  });

  test("el instructor solo ve y descarga lo de sus cursos y sus servicios", async () => {
    const mine = await app.user({ name: "Instructor Propio", roles: ["TEACHER"] });
    const other = await app.user({ name: "Instructor Ajeno", roles: ["TEACHER"] });
    const myCourse = await app.course({ title: "Accesos", teacherId: mine.id });
    const otherCourse = await app.course({ title: "Extintores", teacherId: other.id });
    const myService = await app.service({ managerIds: [mine.id], name: "Mi Torre" });
    const otherService = await app.service({ name: "Otra Torre", clientName: "Cliente Ajeno" });
    const [student, guard, stranger] = [await app.user({ name: "Mi colaboradora" }), await app.user({ name: "Mi guardia" }), await app.user({ name: "Ajeno" })];
    await prisma.serviceAssignment.create({ data: { userId: guard.id, serviceId: myService.id } });
    await prisma.serviceAssignment.create({ data: { userId: stranger.id, serviceId: otherService.id } });
    await app.enroll(student.id, myCourse.id);
    await app.enroll(student.id, otherCourse.id);
    await app.enroll(guard.id, otherCourse.id);
    await app.enroll(stranger.id, otherCourse.id);

    const { body } = await app.as(mine).get("/reports/training");
    const seen = body.items.map((row: TrainingReport["items"][number]) => `${row.person.name}: ${row.course.title}`);
    assert.deepEqual(seen, ["Mi colaboradora: Accesos", "Mi guardia: Extintores"]);
    assert.equal(body.summary.assigned, 2);
    // Lo que alguien adelanta sale en la lista, y aparte se dice que todavía no cuenta.
    const { id } = await app.enroll(guard.id, myCourse.id, { assignedById: guard.id });
    const { total, summary } = (await app.as(mine).get("/reports/training")).body;
    assert.deepEqual([total, summary.assigned, summary.ahead], [3, 2, 1]);
    await prisma.enrollment.delete({ where: { id } });
    assert.equal((await app.as(mine).get(`/reports/training?serviceId=${otherService.id}`)).body.total, 0);

    const { rows } = await readExcel(await app.as(mine).get("/reports/training/export.xlsx"));
    assert.deepEqual(rows.map((row) => row.Colaborador), ["Mi colaboradora", "Mi guardia"]);
    const outside = await readExcel(
      await app.as(mine).get(`/reports/training/export.xlsx?serviceId=${otherService.id}&clientId=${otherService.clientId}`)
    );
    assert.equal(outside.rows.length, 0);
    assert.equal(outside.facts.has("Cliente"), false);
  });

  test("cinco mil renglones salen completos, sin repetir y rápido", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const courses = await Promise.all(Array.from({ length: 5 }, (_, index) => app.course({ title: `Volumen ${index}`, serviceLine: "volumen" })));
    const people = Array.from({ length: 1000 }, (_, index) => ({ id: `volumen-${index}`, displayName: `Volumen ${String(index).padStart(4, "0")}` }));
    await prisma.user.createMany({ data: people });
    await prisma.enrollment.createMany({
      data: people.flatMap((person) => courses.map((course) => ({ userId: person.id, courseId: course.id })))
    });
    const start = performance.now();
    const response = await app.as(admin).get("/reports/training/export.xlsx?search=volumen");
    const elapsed = performance.now() - start;
    const { rows } = await readExcel(response);
    assert.equal(rows.length, 5000);
    assert.equal(new Set(rows.map((row) => `${String(row.Colaborador)}:${String(row.Curso)}`)).size, 5000);
    assert.ok(elapsed < 5000, `Tardó ${Math.round(elapsed)} ms`);
  });
}
