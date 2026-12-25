import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import ExcelJS from "exceljs";
import type { ClientReportData, ClientReportDetail, ClientReportOptions } from "../contract.js";
import { localDayKey } from "../lib/time.js";
import { FULL_REPORT, reportFixtures } from "../test/client-reports.js";
import { startApp, type ApiResponse, type TestUser } from "../test/harness.js";

/** Lo que se lee en el PDF, en un solo renglón. Null si esta máquina no tiene con qué leerlo. */
function pdfText(response: ApiResponse): string | null {
  assert.equal(response.status, 200);
  assert.equal(response.raw.subarray(0, 5).toString(), "%PDF-");
  try {
    return execFileSync("pdftotext", ["-layout", "-", "-"], { input: response.raw }).toString().replace(/\s+/g, " ");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

/** Cada hoja con sus renglones. */
async function sheetsOf(response: ApiResponse): Promise<Map<string, unknown[][]>> {
  assert.equal(response.status, 200);
  const book = new ExcelJS.Workbook();
  // @ts-expect-error exceljs todavía describe el Buffer de antes de Node 22.
  await book.xlsx.load(response.raw);
  return new Map(
    book.worksheets.map((sheet) => {
      const rows: unknown[][] = [];
      sheet.eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
      return [sheet.name, rows];
    })
  );
}

const app = await startApp();
if (app) {
  const { prisma } = app;
  const { at, accredit, site, place } = reportFixtures(app);

  /** Del día -40 al -10: quien acreditó, entró o salió fuera de esas fechas se tiene que notar. */
  const period = { from: at(-40).toISOString(), to: at(-10).toISOString() };

  test("cuenta lo que pasó en el periodo, y guardado ya no cambia", async () => {
    const admin = await app.user({ name: "Quien Prepara", roles: ["ADMIN"] });
    const aid = await app.course({ title: "Primeros auxilios", publishedAt: at(-200) });
    const exam = await app.quiz(aid.id, { questions: 2, topics: ["Vendajes", "Reanimación"] });
    const orders = await app.course({ title: "Consignas de la torre", kind: "SITE_ORDERS", publishedAt: at(-200) });
    const late = await app.course({ title: "Curso que llegó después", publishedAt: at(-2) });
    const tower = await site({ name: "Torre Norte", clientName: "Corporativo Altavista", courses: [aid, orders, late] });
    await prisma.serviceCourse.updateMany({ where: { serviceId: tower.id, courseId: orders.id }, data: { positions: ["Jefe de turno"] } });
    await prisma.client.update({ where: { id: tower.clientId }, data: { contactPhone: "55 1234 5678" } });

    const ana = await app.user({ name: "Ana López" });
    const beto = await app.user({ name: "Beto Ríos" });
    const carla = await app.user({ name: "Carla Ruiz", email: "carla@pruebas.local", phone: "5599998888" });
    const dora = await app.user({ name: "Dora Paz" });
    const elsa = await app.user({ name: "Elsa Mora" });
    const fito = await app.user({ name: "Fito Luna" });
    const gina = await app.user({ name: "Gina Solís" });
    const hugo = await app.user({ name: "Hugo Tapia" });
    const baja = await app.user({ name: "Iván Baja", status: "DISABLED" });

    await place(ana, tower.id, -100, undefined, "Jefe de turno");
    for (const person of [beto, carla, dora, fito, baja]) {
      await place(person, tower.id);
    }
    await place(elsa, tower.id, -100, -20);
    await place(gina, tower.id, -3);
    await place(hugo, tower.id, -100, -60);

    await accredit(ana, aid, { on: -20, score: 96, folio: "TSC-ANA-1" });
    await accredit(ana, orders, { on: -18, score: 88, folio: "TSC-ANA-2" });
    // Acreditó después del último día del periodo.
    await accredit(beto, aid, { on: -5, score: 91, folio: "TSC-BETO" });
    await accredit(elsa, aid, { on: -30, score: 90, folio: "TSC-ELSA", until: 300 });
    await accredit(fito, aid, { on: -25, score: 99, folio: "TSC-FITO", revoked: true });
    await accredit(hugo, aid, { on: -70, score: 80, folio: "TSC-HUGO" });
    await app.enroll(carla.id, aid.id, { enrolledAt: at(-30), expiresAt: at(-15), reinforcementPending: true, lastScorePercent: 40 });
    await prisma.reinforcement.create({
      data: { userId: carla.id, courseId: aid.id, quizId: exam.id, topics: [], createdAt: at(-15), scheduledFor: at(3), notes: "Nota interna: llegó tarde" }
    });
    await app.enroll(dora.id, aid.id, { enrolledAt: at(-30), expiresAt: at(-12) });
    const session = { status: "DONE" as const, courseId: aid.id, serviceId: tower.id, topics: ["Vendajes"], place: "Caseta 1", instructorId: admin.id };
    await prisma.trainingSession.create({
      data: { ...session, title: "Práctica en caseta", startsAt: at(-22), attendances: { create: [{ userId: ana.id, attended: true }, { userId: dora.id }] } }
    });
    await prisma.trainingSession.create({ data: { ...session, title: "Fuera del periodo", startsAt: at(-5) } });

    const body = { clientId: tower.clientId, title: "Reporte de prueba", intro: "Gracias por su confianza.", ...period, options: FULL_REPORT };
    const preview = await app.as(admin).post("/client-reports/preview", body);
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    const data = preview.body as ClientReportData;

    // Seis personas trabajaron ahí. A Ana, por su puesto, se le piden dos cursos.
    assert.deepEqual(data.people?.map((person) => person.name), ["Ana López", "Beto Ríos", "Carla Ruiz", "Dora Paz", "Elsa Mora", "Fito Luna"]);
    assert.deepEqual(data.summary?.compliance, { assigned: 7, accredited: 3, percent: 42, light: "RED" });
    assert.equal(data.summary?.certificates, 3);
    assert.equal(data.summary?.hours, 4.5);
    assert.match(data.summary!.verdict, /^Requiere un plan formal de capacitación\. El 42% .* El nivel que buscamos es 90% o más\.$/);
    assert.deepEqual(data.people?.[0], {
      name: "Ana López",
      jobTitle: "Jefe de turno",
      serviceName: "Torre Norte",
      accredited: 2,
      required: 2,
      ready: true,
      averageScore: 92,
      certificates: [
        { courseTitle: "Primeros auxilios", folio: "TSC-ANA-1", issuedAt: at(-20).toISOString(), validUntil: null, scorePercent: 96 },
        { courseTitle: "Consignas de la torre", folio: "TSC-ANA-2", issuedAt: at(-18).toISOString(), validUntil: null, scorePercent: 88 }
      ]
    });
    assert.deepEqual(data.people?.[1]?.certificates, []);
    assert.deepEqual(data.courses?.map((course) => [course.title, course.compliance.accredited, course.compliance.assigned]), [
      ["Primeros auxilios", 2, 6],
      ["Consignas de la torre", 1, 1]
    ]);
    assert.deepEqual(data.sessions, [
      { title: "Práctica en caseta", startsAt: at(-22).toISOString(), place: "Caseta 1", instructorName: "Quien Prepara", topics: ["Vendajes"], attended: 1 }
    ]);
    assert.deepEqual(data.pending, {
      count: 2,
      items: [
        { name: "Carla Ruiz", courseTitle: "Primeros auxilios", situation: "Por reforzar", plan: "Refuerzo programado", date: at(3).toISOString() },
        { name: "Dora Paz", courseTitle: "Primeros auxilios", situation: "Fuera de plazo", plan: "Por programar", date: null }
      ]
    });
    assert.match(data.scopeNote, /^Este reporte abarca a 6 colaboradores de Torre Norte y 2 cursos, del .+\. Cuenta también a quien salió en ese tiempo y toma como acreditado lo que estaba vigente el .+\.$/);
    // Nadie presentó exámenes en esas fechas: el apartado se quita y se le avisa a quien lo prepara.
    assert.equal(data.topics, null);
    for (const expected of [/en rojo, con 42%/, /constancia está revocada/, /seguimiento sin fecha/, /Curso que llegó después/, /nadie presentó exámenes/]) {
      assert.ok(data.warnings.some((text) => expected.test(text)), `falta el aviso ${String(expected)}: ${data.warnings.join(" | ")}`);
    }

    // Solo quien trabaja ahí hoy: Elsa ya salió.
    const active = await app.as(admin).post("/client-reports/preview", { ...body, options: { ...FULL_REPORT, activeOnly: true } });
    assert.equal(JSON.stringify(active.body).includes("Elsa"), false);
    assert.equal(active.body.summary.people, 5);

    // Dos toques al botón hacen un solo reporte.
    const [saved, again] = await Promise.all([app.as(admin).post("/client-reports", body), app.as(admin).post("/client-reports", body)]);
    assert.equal(saved.status, 201, JSON.stringify(saved.body));
    assert.equal(again.body.id, saved.body.id);
    assert.equal(await prisma.clientReport.count(), 1);
    assert.equal(await prisma.auditEvent.count({ where: { action: "CLIENT_REPORT_CREATED" } }), 1);
    const report = saved.body as ClientReportDetail;
    assert.deepEqual([report.clientName, report.serviceName, report.percent, report.light, report.createdByName], [
      "Corporativo Altavista",
      null,
      42,
      "RED",
      "Quien Prepara"
    ]);
    assert.ok(report.message.length <= 600 && report.message.includes(data.summary!.verdict));
    // A Dora nadie le ha programado nada, así que no se promete un plan.
    assert.match(report.message, /En seguimiento: 2 colaboradores\./);
    assert.equal(report.whatsappUrl, `https://wa.me/525512345678?text=${encodeURIComponent(report.message)}`);

    // Cambia todo y el reporte sigue diciendo lo mismo.
    await prisma.enrollment.updateMany({ data: { status: "SUSPENDED" } });
    await prisma.user.update({ where: { id: ana.id }, data: { displayName: "Otro Nombre" } });
    await prisma.course.update({ where: { id: aid.id }, data: { title: "Otro título" } });
    await prisma.client.update({ where: { id: tower.clientId }, data: { name: "Otro cliente" } });
    const later = (await app.as(admin).get(`/client-reports/${report.id}`)).body as ClientReportDetail;
    assert.deepEqual(later, report);
    const [pdf, excel] = await Promise.all(["pdf", "xlsx"].map((kind) => app.as(admin).get(`/client-reports/${report.id}/file.${kind}`)));
    assert.equal(pdf!.headers["content-type"], "application/pdf");
    assert.equal(pdf!.headers["content-disposition"], `attachment; filename="Reporte de prueba.pdf"; filename*=UTF-8''Reporte%20de%20prueba.pdf`);
    const sheets = await sheetsOf(excel!);
    assert.deepEqual([...sheets.keys()], ["Reporte", "Resumen", "Cursos", "Colaboradores", "Constancias", "Capacitación en sitio", "Seguimiento"]);
    assert.deepEqual(sheets.get("Constancias")?.map((row) => row[2]), ["Folio", "TSC-ANA-1", "TSC-ANA-2", "TSC-ELSA"]);
    const read = pdfText(pdf!);
    if (read !== null) {
      for (const expected of ["Corporativo Altavista", "Ana López", "TSC-ANA-1", "Refuerzo programado", "Por definir", "42%", "/verificar"]) {
        assert.ok(read.includes(expected), `el PDF no dice ${expected}`);
      }
    }
    // Lo interno no sale en ningún lado.
    const everything = [JSON.stringify(report), read ?? "", JSON.stringify([...sheets])].join(" ");
    for (const secret of ["carla@pruebas.local", "5599998888", "Nota interna", "llegó tarde", "TSC-FITO", "TSC-BETO", "Iván Baja"]) {
      assert.equal(everything.includes(secret), false, `se coló ${secret}`);
    }

    // Enviado: la primera fecha se queda y las constancias incluidas quedan como compartidas.
    const shared = at(-1);
    await prisma.certificate.update({ where: { folio: "TSC-ELSA" }, data: { clientSharedAt: shared } });
    const sent = (await app.as(admin).put(`/client-reports/${report.id}/sent`, { via: "WhatsApp" })).body as ClientReportDetail;
    assert.equal(sent.sentVia, "WhatsApp");
    const fixed = (await app.as(admin).put(`/client-reports/${report.id}/sent`, { via: "Correo" })).body as ClientReportDetail;
    assert.deepEqual([fixed.sentAt, fixed.sentVia], [sent.sentAt, "Correo"]);
    const papers = await prisma.certificate.findMany({ where: { userId: { in: [ana.id, beto.id, elsa.id] } }, orderBy: { folio: "asc" } });
    assert.deepEqual(papers.map((paper) => [paper.folio, paper.clientSharedAt?.toISOString() ?? null]), [
      ["TSC-ANA-1", sent.sentAt],
      ["TSC-ANA-2", sent.sentAt],
      ["TSC-BETO", null],
      ["TSC-ELSA", shared.toISOString()]
    ]);

    assert.deepEqual((await app.as(admin).delete(`/client-reports/${report.id}`)).body, { ok: true });
    assert.deepEqual((await app.as(admin).delete(`/client-reports/${report.id}`)).body, { ok: true });
    assert.equal((await app.as(admin).get(`/client-reports/${report.id}`)).status, 404);
    const actions = await prisma.auditEvent.findMany({ where: { targetId: report.id }, orderBy: { createdAt: "asc" }, select: { action: true } });
    assert.deepEqual(actions.map((item) => item.action).sort(), [
      "CLIENT_REPORT_CREATED",
      "CLIENT_REPORT_DELETED",
      "CLIENT_REPORT_DOWNLOADED",
      "CLIENT_REPORT_DOWNLOADED",
      "CLIENT_REPORT_SENT",
      "CLIENT_REPORT_SENT"
    ]);
  });

  test("se anota qué día se mandó, y el día se puede corregir", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const course = await app.course({ title: "Rondines", publishedAt: at(-200) });
    const gate = await site({ name: "Acceso Dos", clientName: "Parque Inventado", courses: [course] });
    const [paz, sol] = [await app.user({ name: "Paz Lira" }), await app.user({ name: "Sol Rey" })];
    await Promise.all([paz, sol].map((person) => place(person, gate.id)));
    await accredit(paz, course, { on: -20, score: 90, folio: "TSC-PAZ" });
    await accredit(sol, course, { on: -20, score: 90, folio: "TSC-SOL" });
    // La de Sol ya se le había compartido con otro reporte.
    const before = at(-15);
    await prisma.certificate.update({ where: { folio: "TSC-SOL" }, data: { clientSharedAt: before } });

    const body = { serviceId: gate.id, title: "Rondines del mes", ...period, options: FULL_REPORT };
    const { id } = (await app.as(admin).post("/client-reports", body)).body as ClientReportDetail;
    await prisma.clientReport.update({ where: { id }, data: { createdAt: at(-5) } });
    const mark = (via: string, on?: Date) => app.as(admin).put(`/client-reports/${id}/sent`, { via, ...(on ? { on: on.toISOString() } : {}) });

    for (const wrong of [at(2), at(-9)]) {
      const { status, body: problem } = await mark("Correo", wrong);
      assert.equal(status, 400);
      assert.match(problem.fields.on, /^(Elige hoy o un día anterior|Se hizo el .+ Elige ese día o uno posterior)\.$/);
    }
    const day = (date: Date | string | null | undefined) => (date ? localDayKey(new Date(date)) : null);
    const shared = async () =>
      (await prisma.certificate.findMany({ where: { folio: { in: ["TSC-PAZ", "TSC-SOL"] } }, orderBy: { folio: "asc" } })).map((paper) => day(paper.clientSharedAt));

    const sent = (await mark("Correo", at(-3))).body as ClientReportDetail;
    assert.deepEqual([day(sent.sentAt), sent.sentVia, await shared()], [day(at(-3)), "Correo", [day(at(-3)), day(before)]]);
    // Repetirlo igual no cambia nada. Sin decir el día, se queda el que estaba.
    assert.equal(((await mark("Correo", at(-3))).body as ClientReportDetail).sentAt, sent.sentAt);
    assert.equal(((await mark("En persona")).body as ClientReportDetail).sentAt, sent.sentAt);
    const moved = (await mark("En persona", at(-5))).body as ClientReportDetail;
    assert.deepEqual([day(moved.sentAt), await shared()], [day(at(-5)), [day(at(-5)), day(before)]]);
    // El mismo día en que se hizo nunca queda antes de la hora en que se hizo.
    assert.ok(moved.sentAt! >= moved.createdAt);
    const log = await prisma.auditEvent.findMany({ where: { targetId: id, action: "CLIENT_REPORT_SENT" }, orderBy: { createdAt: "asc" }, select: { summary: true } });
    assert.equal(log.length, 3);
    assert.match(log[1]!.summary, /antes Correo, ahora En persona\.$/);
    assert.match(log[2]!.summary, /antes En persona el .+, ahora En persona el .+\.$/);
  });

  test("con el plan escrito el reporte lo presenta, y quien va a tiempo no parece un problema", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const [first, second] = [await app.course({ publishedAt: at(-200) }), await app.course({ publishedAt: at(-200) })];
    const gate = await site({ name: "Acceso Uno", clientName: "Parque Ficticio", courses: [first, second] });
    const [done, fresh, lapsed] = [await app.user(), await app.user(), await app.user()];
    await Promise.all([done, fresh, lapsed].map((person) => place(person, gate.id)));
    await accredit(done, first, { on: -70, score: 90, folio: "TSC-DONE-1" });
    await accredit(done, second, { on: -70, score: 90, folio: "TSC-DONE-2" });
    await app.enroll(fresh.id, first.id, { enrolledAt: at(-12), expiresAt: at(5) });
    await app.enroll(fresh.id, second.id, { enrolledAt: at(-12) });
    // Le caducó: ni es un caso abierto ni va a tiempo.
    await accredit(lapsed, first, { on: -400, score: 90, folio: "TSC-LAPSED", until: -15 });

    const body = { serviceId: gate.id, title: "Avance", ...period, options: FULL_REPORT };
    const plan = "Fresia termina el 5 de enero.\nLa sesión en sitio es el sábado.";
    const without = (await app.as(admin).post("/client-reports", body)).body as ClientReportDetail;
    const { body: report } = await app.as(admin).post("/client-reports", { ...body, plan });
    const { data, message } = report as ClientReportDetail;
    assert.deepEqual(data.pending, { count: 0, items: [], onTime: { people: 1, courses: 2 } });
    assert.match(without.data.summary!.verdict, /^Requiere un plan formal/);
    assert.match(data.summary!.verdict, /^Con plan de trabajo\. El 33% /);
    const asksForPlan = (warnings: string[]) => warnings.some((text) => /Escribe el plan de trabajo/.test(text));
    assert.deepEqual([asksForPlan(without.data.warnings), asksForPlan(data.warnings)], [true, false]);
    // Sin constancias en el periodo no se presume un cero.
    assert.match(message, /3 colaboradores en el periodo\./);
    assert.doesNotMatch(message, /0 constancias/);

    const sheets = await sheetsOf(await app.as(admin).get(`/client-reports/${report.id}/file.xlsx`));
    assert.match(JSON.stringify(sheets.get("Reporte")), /Plan de trabajo.*Fresia termina.*1 colaborador está terminando 2 cursos dentro de su plazo/);
    const read = pdfText(await app.as(admin).get(`/client-reports/${report.id}/file.pdf`));
    if (read !== null) {
      for (const expected of ["Plan de trabajo", "La sesión en sitio es el sábado", "No quedan casos de este periodo por reforzar ni fuera de plazo", "está terminando 2 cursos"]) {
        assert.ok(read.includes(expected), `el PDF no dice ${expected}`);
      }
      assert.doesNotMatch(read, /Capacitación en sitio|Constancias emitidas|Horas de capacitación/);
    }
  });

  test("un curso de nombre muy largo no esconde su calificación en el PDF", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const title = "Atención a emergencias médicas y primeros auxilios para el personal de vigilancia que cuida accesos ".repeat(2).slice(0, 160).trim();
    const course = await app.course({ title, publishedAt: at(-200) });
    const gate = await site({ name: "Caseta Poniente", clientName: "Residencial Poniente", courses: [course] });
    const ana = await app.user({ name: "Ana Larga" });
    await place(ana, gate.id);
    await accredit(ana, course, { on: -20, score: 87.5, folio: "TSC-LARGA" });
    const options: ClientReportOptions = { ...FULL_REPORT, people: false, certificates: false, pendingNames: false };
    const { body } = await app.as(admin).post("/client-reports", { serviceId: gate.id, title: "Avance", ...period, options });
    const read = pdfText(await app.as(admin).get(`/client-reports/${body.id}/file.pdf`));
    if (read !== null) {
      assert.match(read, /87\.5%/);
    }
  });

  test("lo que se apaga no sale en los datos, el mensaje, el PDF ni el Excel", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const aid = await app.course({ title: "Manejo de extintores", publishedAt: at(-200) });
    const orders = await app.course({ title: "Consignas de la planta", kind: "SITE_ORDERS", publishedAt: at(-200) });
    const exam = await app.quiz(aid.id, { questions: 2, topics: ["Clases de fuego", "Distancia segura"] });
    const plant = await site({ name: "Planta Sur", clientName: "Alimentos Ficticios", courses: [aid, orders] });
    const lola = await app.user({ name: "Lola Quiroz" });
    const memo = await app.user({ name: "Memo Zárate" });
    const nora = await app.user({ name: "Nora Uribe" });
    await Promise.all([place(lola, plant.id), place(memo, plant.id), place(nora, plant.id, -100, -20)]);
    await accredit(lola, aid, { on: -20, score: 96.37, folio: "TSC-LOLA" });
    await accredit(nora, aid, { on: -30, score: 81.52, folio: "TSC-NORA" });
    await app.enroll(memo.id, aid.id, { enrolledAt: at(-30), reinforcementPending: true, lastScorePercent: 47.61 });
    await prisma.reinforcement.create({
      data: { userId: memo.id, courseId: aid.id, quizId: exam.id, topics: [], createdAt: at(-15), scheduledFor: at(4) }
    });
    await prisma.quizAttempt.create({
      data: {
        userId: lola.id,
        quizId: exam.id,
        status: "PASSED",
        submittedAt: at(-20),
        topicScores: [
          { topic: "Clases de fuego", correct: 1, total: 1, percent: 100 },
          { topic: "Distancia segura", correct: 0, total: 1, percent: 0 }
        ]
      }
    });
    await prisma.trainingSession.create({
      data: { title: "Simulacro nocturno", status: "DONE", serviceId: plant.id, startsAt: at(-21), topics: ["Evacuación"], place: "Patio de maniobras" }
    });

    const outputs = async (options: Partial<ClientReportOptions>) => {
      const body = { serviceId: plant.id, title: "Avance de la planta", ...period, options: { ...FULL_REPORT, ...options } };
      const { body: report, status } = await app.as(admin).post("/client-reports", body);
      assert.equal(status, 201, JSON.stringify(report));
      const pdf = pdfText(await app.as(admin).get(`/client-reports/${report.id}/file.pdf`));
      const sheets = await sheetsOf(await app.as(admin).get(`/client-reports/${report.id}/file.xlsx`));
      return { report: report as ClientReportDetail, sheets, pdf, all: { datos: JSON.stringify(report), pdf, excel: JSON.stringify([...sheets]) } };
    };

    // Qué busca cada opción. Las tres cuentan 2 de 6: 33% en total, 66% y 0% por curso.
    const marks: Array<[Partial<ClientReportOptions>, RegExp]> = [
      [{ summary: false }, /plan formal|"percent":33|0\.33|33%|Cumplimiento: 2 de 6/],
      [{ courses: false }, /"percent":66|0\.66|66%|Consignas de la planta/],
      [{ people: false }, /Lola|Memo|Nora|TSC-/],
      [{ scores: false }, /96\.3|0\.963|81\.5|0\.815|88\.9|0\.889/],
      [{ certificates: false }, /TSC-LOLA|TSC-NORA|\/verificar/],
      [{ topics: false }, /Clases de fuego|Distancia segura/],
      [{ sessions: false }, /Simulacro|Patio de maniobras|Evacuación|1 sesión/],
      [{ pending: false }, /[Pp]or reforzar|Refuerzo programado|En seguimiento/],
      [{ activeOnly: true }, /Nora|81\.5|0\.815/]
    ];
    const full = await outputs({});
    assert.match(full.report.message, /En seguimiento, con su plan: 1 colaborador\./);
    // Lo que falló un colaborador nunca sale, ni con todo encendido.
    assert.doesNotMatch(Object.values(full.all).join(" "), /47\.6/);
    for (const [change, mark] of marks) {
      const cut = await outputs(change);
      for (const [where, text] of Object.entries(cut.all)) {
        if (text !== null) {
          const label = `${JSON.stringify(change)} en ${where}`;
          assert.match(full.all[where as keyof typeof full.all]!, mark, `${label}: encendido tendría que salir`);
          assert.doesNotMatch(text, mark, label);
        }
      }
    }

    // Sin nombres, el seguimiento sale en números aunque la lista de personas esté encendida.
    const counted = await outputs({ pendingNames: false });
    assert.deepEqual(counted.report.data.pending, {
      count: 1,
      items: [
        { name: null, courseTitle: "Manejo de extintores", situation: "1 colaborador por reforzar", plan: "Refuerzo programado", date: at(4).toISOString() }
      ]
    });
    assert.doesNotMatch(JSON.stringify(counted.sheets.get("Seguimiento")), /Memo/);
    assert.doesNotMatch(counted.pdf?.split("Seguimiento")[1] ?? "", /Memo/);
    // Tampoco se deduce de cuántos cursos tiene cada quien.
    const perPerson = /"required":\d|Cursos al día|Cursos pedidos|Acreditados de/;
    assert.deepEqual(counted.report.data.people!.map((person) => [person.accredited, person.required, person.ready]), Array(3).fill([null, null, null]));
    for (const [where, text] of Object.entries(counted.all)) {
      assert.doesNotMatch(text ?? "", perPerson, where);
    }
    assert.match(full.pdf ?? "Cursos al día", /Cursos al día/);

    // Sin calificaciones y con una sola persona examinada, los temas dirían cuánto sacó.
    const alone = await outputs({ scores: false });
    assert.equal(alone.report.data.topics, null);
    assert.ok(alone.report.data.warnings.some((text) => text.startsWith("Muy poca gente presentó examen")));
    const topicScores = [{ topic: "Clases de fuego", correct: 1, total: 1, percent: 100 }];
    await prisma.quizAttempt.createMany({
      data: [memo, nora].map(({ id }) => ({ userId: id, quizId: exam.id, status: "PASSED" as const, submittedAt: at(-20), topicScores }))
    });
    const several = (await outputs({ scores: false })).report.data;
    assert.deepEqual([several.topics?.length, several.warnings.some((text) => text.startsWith("Muy poca gente"))], [2, false]);

    const nothing = Object.fromEntries(Object.keys(FULL_REPORT).map((key) => [key, false])) as ClientReportOptions;
    const empty = await outputs(nothing);
    assert.deepEqual([...empty.sheets.keys()], ["Reporte"]);
    assert.ok(empty.report.data.warnings.some((text) => text.includes("saldría vacío")));
    assert.equal(empty.report.percent, null);
  });

  test("el instructor solo prepara y ve los reportes de sus servicios", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const teacher = await app.user({ name: "Instructor Garza", roles: ["TEACHER"], permissions: ["CLIENT_REPORTS"] });
    const outsider = await app.user({ roles: ["TEACHER"], permissions: ["CLIENT_REPORTS"] });
    const course = await app.course({ title: "Accesos", publishedAt: at(-200) });
    const secret = await app.course({ title: "Curso de otro instructor", publishedAt: at(-200) });
    const mine = await site({ name: "Mi edificio", clientName: "Cliente Compartido", courses: [course], managerIds: [teacher.id] });
    const other = await prisma.service.create({ data: { name: "Edificio ajeno", clientId: mine.clientId } });
    await place(await app.user({ name: "Guardia Mío" }), mine.id);
    await place(await app.user({ name: "Guardia Ajeno" }), other.id);

    const body = { title: "Avance", ...period, options: FULL_REPORT };
    const post = (user: TestUser, input: object) => app.as(user).post("/client-reports", { ...body, ...input });
    const byClient = await post(teacher, { clientId: mine.clientId });
    assert.equal(byClient.status, 201, JSON.stringify(byClient.body));
    assert.deepEqual(byClient.body.data.serviceNames, ["Mi edificio"]);
    assert.doesNotMatch(JSON.stringify(byClient.body), /ajeno/i);
    assert.equal((await post(teacher, { serviceId: other.id })).status, 404);
    assert.equal((await post(outsider, { clientId: mine.clientId })).status, 404);
    assert.equal((await post(teacher, { serviceId: mine.id, courseIds: [secret.id] })).status, 400);

    const whole = (await post(admin, { clientId: mine.clientId })).body.id as string;
    const ofMine = (await post(admin, { serviceId: mine.id })).body.id as string;
    const ofOther = (await post(admin, { serviceId: other.id })).body.id as string;
    const list = async (user: TestUser, query = "") =>
      (await app.as(user).get(`/client-reports${query}`)).body.items.map((item: { id: string }) => item.id).sort();
    assert.deepEqual(await list(teacher), [byClient.body.id, ofMine].sort());
    assert.deepEqual(await list(outsider), []);
    assert.deepEqual(await list(admin, `?clientId=${mine.clientId}`), [byClient.body.id, whole, ofMine, ofOther].sort());
    assert.deepEqual(await list(admin, `?serviceId=${other.id}`), [ofOther]);
    for (const id of [whole, ofOther]) {
      assert.equal((await app.as(teacher).get(`/client-reports/${id}`)).status, 404);
      assert.equal((await app.as(teacher).get(`/client-reports/${id}/file.pdf`)).status, 404);
      assert.equal((await app.as(teacher).put(`/client-reports/${id}/sent`, { via: "Correo" })).status, 404);
      assert.equal((await app.as(teacher).delete(`/client-reports/${id}`)).status, 404);
    }
    // Lo ve porque es de su servicio, pero lo hizo otra persona.
    assert.equal((await app.as(teacher).get(`/client-reports/${ofMine}/file.xlsx`)).status, 200);
    assert.equal((await app.as(teacher).delete(`/client-reports/${ofMine}`)).status, 403);

    // Deja de llevar el servicio y deja de ver sus reportes, también el que él hizo.
    await prisma.serviceManager.deleteMany({ where: { userId: teacher.id } });
    assert.deepEqual(await list(teacher), []);

    const plain = await app.user({ roles: ["TEACHER"] });
    const limited = await app.user({ roles: ["ADMIN"], permissions: ["PEOPLE_VIEW"] });
    assert.equal((await post(plain, { serviceId: mine.id })).status, 403);
    assert.equal((await app.as(limited).get("/client-reports")).status, 403);

    // Lo que falta se dice en su campo.
    const wrong = async (input: object) => {
      const response = await app.as(admin).post("/client-reports/preview", { ...body, serviceId: mine.id, ...input });
      assert.equal(response.status, 400, JSON.stringify(response.body));
      return Object.keys(response.body.fields);
    };
    assert.deepEqual(await wrong({ serviceId: null }), ["clientId"]);
    assert.deepEqual(await wrong({ to: at(-50).toISOString() }), ["to"]);
    assert.deepEqual(await wrong({ from: at(2).toISOString(), to: at(9).toISOString() }), ["from"]);
    assert.deepEqual(await wrong({ title: " " }), ["title"]);
    const vacant = await prisma.client.create({ data: { name: "Sin servicios" } });
    assert.deepEqual(await wrong({ serviceId: null, clientId: vacant.id }), ["clientId"]);
  });
}
