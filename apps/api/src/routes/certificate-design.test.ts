/** Firmantes, plantillas y fondos de las constancias. Contrato, sección 10. */
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { test } from "node:test";
import type { CertificateTemplate, Signatory } from "../contract.js";
import { storagePath } from "../lib/storage.js";
import { startApp, type TestUser } from "../test/harness.js";
import { jpg, png } from "../test/images.js";
import { pdfPages, uploadedImages } from "../test/pdf-pages.js";

const app = await startApp();

if (app) {
  const { prisma, as } = app;
  const admin = await app.user({ name: "Admin Uno", roles: ["ADMIN"] });
  const design = { title: "Reconocimiento", legend: "Por concluir {{curso}} el {{fecha}}", backgroundAssetId: null };
  const summaries = async () =>
    (await prisma.auditEvent.findMany({ where: { action: "CERTIFICATE_DESIGN_CHANGED" }, orderBy: { createdAt: "asc" } })).map((event) => event.summary);
  const assetOf = (url: string | null): string => /assets\/([^/]+)\//.exec(url ?? "")![1]!;
  const onDisk = (storageKey: string) => access(storagePath(storageKey)).then(() => true, () => false);
  const issueTo = async (courseId: string): Promise<{ person: TestUser; id: string }> => {
    const person = await app.user();
    await app.enroll(person.id, courseId, { status: "COMPLETED", completedAt: new Date(), accreditedAt: new Date() });
    const response = await as(admin).post("/certificates", { userId: person.id, courseId });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return { person, id: response.body.id };
  };
  const sheet = async (id: string): Promise<string> => (await pdfPages((await as(admin).get(`/certificates/${id}/pdf`)).raw))[0]!;

  test("un instructor ve las plantillas, con sus cursos, y no cambia nada", async () => {
    const teacher = await app.user({ roles: ["TEACHER"] });
    const [mine, other] = [await app.course({ title: "Rondines", teacherId: teacher.id }), await app.course({ title: "Accesos" })];
    // Con ese nombre quedó en la base la de la plataforma anterior.
    const imported = await prisma.certificateTemplate.create({
      data: {
        name: "WordPress diploma-detect legacy template",
        body: { source: "x" },
        courseLinks: { create: [{ courseId: mine.id }, { courseId: other.id }] }
      }
    });
    const read = async (user: TestUser): Promise<CertificateTemplate> =>
      (await as(user).get("/certificate-templates")).body.find((row: CertificateTemplate) => row.id === imported.id);
    const seen = await read(teacher);
    assert.deepEqual([seen.name, seen.title], ["Diploma de la plataforma anterior", "Constancia de capacitación"]);
    assert.deepEqual(seen.courses.map((course) => course.title), ["Rondines"]);
    assert.deepEqual((await read(admin)).courses.map((course) => course.title), ["Accesos", "Rondines"]);

    const student = await app.user();
    assert.equal((await as(student).get("/certificate-templates")).status, 403);
    for (const [user, status] of [[teacher, 403], [student, 403], [null, 401]] as const) {
      assert.equal((await as(user).get("/signatories")).status, status);
      for (const target of ["/signatories", "/signatories/x/signature", "/certificate-templates", "/certificate-templates/preview", "/certificate-templates/background"]) {
        assert.equal((await as(user).post(target)).status, status, target);
      }
      for (const target of ["/signatories/x", "/certificate-templates/x"]) {
        assert.equal((await as(user).put(target)).status, status, target);
        assert.equal((await as(user).delete(target)).status, status, target);
      }
    }
  });

  test("firman tres cuando mucho, en su orden y sin repetirse", async () => {
    const add = (name: string, more: object = {}) => as(admin).post("/signatories", { name, jobTitle: "Dirección", ...more });
    const first = await add("Raúl Vega");
    assert.deepEqual([first.status, first.body.active, first.body.position, first.body.signatureUrl], [201, true, 0, null]);
    assert.deepEqual([(await add("  raul  vega ")).status, (await add("")).status], [409, 400]);
    await add("Sofía Cano");
    // Queda un lugar: de dos altas a la vez entra una.
    const both = await Promise.all([add("Tomás Rey"), add("Úrsula Paz")]);
    assert.deepEqual(both.map((response) => response.status).sort(), [201, 409]);
    const extra = await add("Víctor Mora", { active: false });
    assert.equal(extra.status, 201);

    const change = (row: Signatory, more: object) => as(admin).put(`/signatories/${row.id}`, { name: row.name, jobTitle: row.jobTitle, ...more });
    const full = await change(extra.body, { active: true });
    assert.equal(full.status, 409);
    assert.match(full.body.error, /tres firmantes activos/);
    assert.equal((await change(first.body, { active: false, position: 9 })).body.active, false);
    assert.equal((await change(extra.body, { active: true })).status, 200);
    assert.equal((await change(extra.body, {})).body.active, true);
    const listed: Signatory[] = (await as(admin).get("/signatories")).body;
    assert.equal(listed.at(-1)!.name, "Raúl Vega");
    assert.equal(listed.filter((row) => row.active).length, 3);

    assert.equal((await as(admin).delete(`/signatories/${first.body.id}`)).status, 200);
    assert.equal((await as(admin).delete(`/signatories/${first.body.id}`)).status, 404);
    const log = await summaries();
    assert.ok(log.includes("Cambió al firmante Raúl Vega. Activo: antes sí, ahora no. Orden: antes 0, ahora 9."));
    // Guardar sin cambiar nada no deja rastro.
    assert.equal(log.filter((summary) => summary.startsWith("Cambió al firmante Víctor Mora")).length, 1);
    await prisma.signatory.deleteMany();
  });

  test("un curso con firmantes propios sale con ellos, y los demás con los de siempre", async () => {
    const add = async (name: string, active: boolean): Promise<Signatory> => (await as(admin).post("/signatories", { name, jobTitle: "Dirección", active })).body;
    const [usual, first, second] = [await add("Raúl Vega", true), await add("Sofía Cano", false), await add("Tomás Rey", false)];
    const teacher = await app.user({ name: "Luz Mora", roles: ["TEACHER"] });
    const [own, other] = [await app.course({ title: "Rondines propios", teacherId: teacher.id }), await app.course({ teacherId: teacher.id })];
    const path = `/admin/courses/${own.id}`;
    const signersOf = async (courseId: string): Promise<string[]> => {
      const { id } = await issueTo(courseId);
      const row = await prisma.certificate.findUniqueOrThrow({ where: { id } });
      return (row.snapshot as { signatories: Array<{ name: string }> }).signatories.map(({ name }) => name);
    };

    const chosen = await as(admin).put(path, { signatoryIds: [second.id, first.id] });
    assert.equal(chosen.status, 200, JSON.stringify(chosen.body));
    assert.deepEqual(chosen.body.signatories.map((item: Signatory) => item.name), ["Tomás Rey", "Sofía Cano"]);
    assert.deepEqual(await signersOf(own.id), ["Luz Mora", "Tomás Rey", "Sofía Cano"]);
    assert.deepEqual(await signersOf(other.id), ["Luz Mora", "Raúl Vega"]);

    // Quien imparte sigue guardando su curso, pero no decide quién firma.
    assert.equal((await as(teacher).put(path, { signatoryIds: [] })).status, 403);
    assert.equal((await as(teacher).put(path, { excerpt: "Otra frase", signatoryIds: [second.id, first.id] })).status, 200);
    assert.equal((await as(admin).put(path, { signatoryIds: ["no-existe"] })).status, 400);
    assert.equal((await as(admin).put(path, { signatoryIds: ["a", "b", "c", "d"] })).status, 400);

    // Una copia empieza con los de siempre: se escogieron para ese curso en específico.
    const copy = await as(admin).post(`${path}/duplicate`);
    assert.deepEqual([copy.status, copy.body.signatories], [201, []]);

    const kept = await as(admin).delete(`/signatories/${first.id}`);
    assert.deepEqual([kept.status, kept.body.code], [409, "IN_USE"]);
    assert.match(kept.body.error, /Rondines propios/);
    const listed: Signatory[] = (await as(admin).get("/signatories")).body;
    assert.deepEqual(listed.map((row) => row.courses.length), [0, 1, 1]);

    assert.deepEqual((await as(admin).put(path, { signatoryIds: [] })).body.signatories, []);
    assert.deepEqual(await signersOf(own.id), ["Luz Mora", "Raúl Vega"]);
    assert.equal((await as(admin).delete(`/signatories/${first.id}`)).status, 200);
    const log = await prisma.auditEvent.findMany({ where: { targetId: own.id, summary: { startsWith: "Cambió quién firma" } }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(log.map((event) => event.summary), [
      'Cambió quién firma la constancia de "Rondines propios": ahora Tomás Rey y Sofía Cano.',
      'Cambió quién firma la constancia de "Rondines propios": ahora los de siempre.'
    ]);
    await prisma.signatory.deleteMany({ where: { id: { in: [usual.id, second.id] } } });
  });

  test("cambiar o borrar una firma no toca las constancias que ya la llevan", async () => {
    const teacher = await app.user({ name: "Luz Mora", roles: ["TEACHER"] });
    const course = await app.course({ teacherId: teacher.id });
    const { body: signatory } = await as(admin).post("/signatories", { name: "Raúl Vega", jobTitle: "Dirección" });
    const sign = async (shade: number): Promise<string> => {
      const response = await as(admin).upload(`/signatories/${signatory.id}/signature`, png(600, 200, shade));
      assert.equal(response.status, 200, JSON.stringify(response.body));
      return assetOf(response.body.signatureUrl);
    };
    // La primera nunca llegó a una constancia: al cambiarla se borra, también del disco.
    const unused = await prisma.asset.findUniqueOrThrow({ where: { id: await sign(10) } });
    assert.deepEqual([unused.private, await onDisk(unused.storageKey)], [true, true]);
    const used = await sign(20);
    assert.equal(await prisma.asset.count({ where: { id: unused.id } }), 0);
    assert.equal(await onDisk(unused.storageKey), false);

    await as(teacher).upload("/me/signature", png(600, 200, 30));
    const own = (await prisma.user.findUniqueOrThrow({ where: { id: teacher.id } })).signatureAssetId!;
    const { id } = await issueTo(course.id);
    const before = await sheet(id);
    assert.equal(uploadedImages(before), 2);

    await sign(40);
    await as(teacher).delete("/me/signature");
    await as(admin).delete(`/signatories/${signatory.id}`);
    for (const asset of await prisma.asset.findMany({ where: { id: { in: [used, own] } } })) {
      assert.equal(await onDisk(asset.storageKey), true);
    }
    assert.equal(await prisma.asset.count({ where: { id: { in: [used, own] } } }), 2);
    assert.equal(await sheet(id), before);
    // En papel se firma a mano: van los renglones y no las imágenes.
    const paper = await pdfPages((await as(admin).get(`/certificates/${id}/pdf?variant=print`)).raw);
    assert.equal(uploadedImages(paper[0]!), 0);
    // La siguiente ya sale sin ellas.
    assert.equal(uploadedImages(await sheet((await issueTo(course.id)).id)), 0);
  });

  test("una firma que no se puede imprimir se rechaza al subirla y no deja archivos sueltos", async () => {
    const { body: signatory } = await as(admin).post("/signatories", { name: "Yara Solís", jobTitle: "Capital Humano" });
    const before = await prisma.asset.count();
    const cut = png(600, 200);
    for (const [file, status] of [
      [jpg(600, 200), 415],
      [png(200, 80), 400],
      [png(4200, 300), 400],
      [{ ...cut, bytes: cut.bytes.subarray(0, 60) }, 400]
    ] as const) {
      const response = await as(admin).upload(`/signatories/${signatory.id}/signature`, file);
      assert.equal(response.status, status, response.body.error);
    }
    assert.equal((await as(admin).upload("/signatories/no-existe/signature", cut)).status, 404);
    assert.equal(await prisma.asset.count(), before);
    await prisma.signatory.deleteMany();
  });

  test("una plantilla se crea, se cambia y se borra si nadie la usa", async () => {
    const save = (body: object) => as(admin).post("/certificate-templates", { name: "Accesos", ...design, ...body });
    const problem = async (field: string, body: object): Promise<string> => {
      const response = await save(body);
      assert.equal(response.status, 400);
      return response.body.fields[field];
    };
    assert.equal(
      await problem("legend", { legend: "Folio {{numero}}" }),
      "No existe {{numero}}. Puedes usar {{persona}}, {{curso}}, {{horas}}, {{fecha}}, {{folio}} y {{calificacion}}."
    );
    assert.match(await problem("title", { title: "Constancia DC-3" }), /no puede llamarse DC-3/);
    assert.match(await problem("title", { title: "a".repeat(81) }), /80 caracteres/);
    assert.match(await problem("legend", { legend: "a".repeat(501) }), /500 caracteres/);
    assert.equal(await problem("legend", { legend: "uno\n".repeat(7) }), "Escríbela en 6 renglones cuando mucho.");
    assert.equal(await problem("name", { name: " " }), "Falta este dato.");
    assert.equal(await problem("backgroundAssetId", { backgroundAssetId: "inventado" }), "Ese fondo ya no está. Súbelo otra vez.");

    // Dos veces el mismo botón: queda una.
    const [one, two] = await Promise.all([save({}), save({ name: "accesos" })]);
    assert.deepEqual([one.status, two.status].sort(), [201, 409]);
    const template: CertificateTemplate = one.status === 201 ? one.body : two.body;
    const changed = await as(admin).put(`/certificate-templates/${template.id}`, { name: "Accesos", ...design, title: "Diploma" });
    assert.deepEqual([changed.status, changed.body.title, changed.body.legend], [200, "Diploma", design.legend]);
    assert.ok((await summaries()).some((summary) => summary.endsWith("Título: antes Reconocimiento, ahora Diploma.")));

    const course = await app.course({ title: "Control de accesos" });
    await prisma.certificateTemplateCourse.create({ data: { templateId: template.id, courseId: course.id } });
    const busy = await as(admin).delete(`/certificate-templates/${template.id}`);
    assert.deepEqual([busy.status, busy.body.code], [409, "IN_USE"]);
    assert.match(busy.body.error, /La usa Control de accesos\./);
    await prisma.certificateTemplateCourse.deleteMany({ where: { templateId: template.id } });
    assert.deepEqual((await as(admin).delete(`/certificate-templates/${template.id}`)).body, { ok: true });
    assert.equal((await as(admin).put(`/certificate-templates/${template.id}`, { name: "Accesos", ...design })).status, 404);
  });

  test("el fondo se revisa al subirlo, se ve con un enlace y se conserva mientras alguna constancia lo lleve", async () => {
    const upload = (file: ReturnType<typeof png>) => as(admin).upload("/certificate-templates/background", file);
    const before = await prisma.asset.count();
    for (const [file, pattern] of [
      [png(1200, 900), /1200 píxeles/],
      [jpg(1700, 2200), /hoja horizontal/],
      [jpg(5000, 3800), /demasiado grande/]
    ] as const) {
      const response = await upload(file);
      assert.equal(response.status, 400);
      assert.match(response.body.error, pattern);
    }
    assert.equal(await prisma.asset.count(), before);

    const { body: saved } = await upload(jpg(3300, 2550));
    assert.equal((await as(null).get(saved.url)).headers["content-type"], "image/jpeg");
    // Sin la firma del enlace no se abre.
    assert.equal((await as(null).get(saved.url.split("?")[0])).status, 410);
    const { body: template } = await as(admin).post("/certificate-templates", { name: "Con fondo", ...design, backgroundAssetId: saved.backgroundAssetId });
    assert.equal(assetOf(template.backgroundUrl), saved.backgroundAssetId);

    const course = await app.course();
    await prisma.certificateTemplateCourse.create({ data: { templateId: template.id, courseId: course.id } });
    const { id } = await issueTo(course.id);
    const printed = await sheet(id);
    assert.equal(uploadedImages(printed), 1);
    // Otro fondo para las siguientes. La que ya se entregó sigue igual.
    const { body: next } = await upload(png(1500, 1100));
    const put = (backgroundAssetId: string | null) => as(admin).put(`/certificate-templates/${template.id}`, { name: "Con fondo", ...design, backgroundAssetId });
    assert.equal((await put(next.backgroundAssetId)).status, 200);
    assert.equal(await sheet(id), printed);
    // Ese segundo fondo no llegó a ninguna constancia: al quitarlo se borra.
    assert.equal((await put(null)).body.backgroundUrl, null);
    assert.deepEqual(
      [await prisma.asset.count({ where: { id: saved.backgroundAssetId } }), await prisma.asset.count({ where: { id: next.backgroundAssetId } })],
      [1, 0]
    );
  });

  test("firmas y fondos se suben hasta diez veces por minuto, cada cosa con su cuenta", async () => {
    const eager = await app.user({ roles: ["ADMIN"] });
    // Un archivo que no sirve también cuenta: revisarlo es lo que cuesta.
    const tries = async (path: string) => {
      const answers = [];
      for (let time = 0; time < 11; time += 1) {
        answers.push((await as(eager).upload(path, png(200, 80))).status);
      }
      return answers;
    };
    assert.deepEqual(await tries("/certificate-templates/background"), [...Array(10).fill(400), 429]);
    assert.deepEqual(await tries("/signatories/x/signature"), [...Array(10).fill(404), 429]);
  });

  test("la muestra se ve antes de guardar, con los firmantes de hoy, y no vale como constancia", async () => {
    const { body: signatory } = await as(admin).post("/signatories", { name: "Raúl Vega", jobTitle: "Dirección" });
    await as(admin).upload(`/signatories/${signatory.id}/signature`, png(600, 200));
    const counts = async () => [await prisma.certificate.count(), await prisma.certificateTemplate.count()];
    const before = await counts();
    const sample = await as(admin).post("/certificate-templates/preview", design);
    assert.deepEqual([sample.status, sample.headers["content-type"]], [200, "application/pdf"]);
    const pages = await pdfPages(sample.raw);
    assert.deepEqual([pages.length, uploadedImages(pages[0]!)], [1, 1]);
    assert.deepEqual(await counts(), before);
    assert.equal((await as(admin).post("/certificate-templates/preview", { ...design, legend: "{{nombre}}" })).status, 400);
    assert.equal((await as(null).get("/certificates/verify/MUESTRA")).body.result, "NOT_FOUND");
  });
}
