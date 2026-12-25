/** Constancias: emitir, revocar, comprobar, entregar e imprimir. Contrato, sección 10. */
import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import type { CertificateCheck, CertificateRow, CertificateService, PendingCertificate } from "../contract.js";
import { renewEnrollment } from "../lib/assignments.js";
import { certificateSeal, readSnapshot } from "../lib/issue-certificate.js";
import { startApp, type TestUser } from "../test/harness.js";
import { pdfPages } from "../test/pdf-pages.js";

const app = await startApp();

if (app) {
  const { prisma, as } = app;
  const DAY = 86_400_000;
  const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

  /** Alguien que ya terminó ese curso. */
  const graduate = async (courseId: string, name?: string, data: Parameters<typeof app.enroll>[2] = {}): Promise<TestUser> => {
    const person = await app.user(name ? { name } : {});
    await app.enroll(person.id, courseId, {
      status: "COMPLETED",
      progressPercent: 100,
      completedAt: new Date(),
      accreditedAt: new Date(),
      scorePercent: 92.5,
      ...data
    });
    return person;
  };
  const issue = async (by: TestUser, person: TestUser, courseId: string): Promise<CertificateRow> => {
    const response = await as(by).post("/certificates", { userId: person.id, courseId });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return response.body;
  };
  const notices = (person: TestUser) => prisma.notification.findMany({ where: { userId: person.id }, orderBy: { createdAt: "asc" } });
  const audits = (action: string, personId: string) =>
    prisma.auditEvent.findMany({ where: { action, targetId: personId }, orderBy: { createdAt: "asc" } });
  const verify = async (text: string, ip = "10.0.0.1"): Promise<CertificateCheck> => {
    const response = await app.server.inject({ url: `/certificates/verify/${encodeURIComponent(text)}`, remoteAddress: ip });
    assert.equal(response.statusCode, 200, response.body);
    return response.json();
  };

  test("se emite, se comprueba, se revoca con motivo y sale otra con folio nuevo", async () => {
    const admin = await app.user({ name: "Admin Uno", roles: ["ADMIN"] });
    const course = await app.course({ title: "Control de accesos", certificateHours: 8 });
    const person = await graduate(course.id, "Ana Peña Solís");

    const first = await issue(admin, person, course.id);
    assert.equal(first.personName, "Ana Peña Solís");
    assert.deepEqual([first.stage, first.status, first.current, first.hours, first.issuedByName], ["ISSUED", "ISSUED", true, 8, "Admin Uno"]);
    assert.match(first.folio, /^TSC-\d{8}-[2-9A-Z]{6}$/);

    // Repetirla no saca otra, y dice cuál es la que ya tiene.
    const again = await as(admin).post("/certificates", { userId: person.id, courseId: course.id });
    assert.deepEqual([again.status, again.body.code], [409, "ALREADY_ISSUED"]);
    assert.match(again.body.error, new RegExp(first.folio));

    const pdf = await as(person).get(`/certificates/${first.id}/pdf?download=1`);
    assert.deepEqual([pdf.status, pdf.headers["content-type"]], [200, "application/pdf"]);
    assert.match(String(pdf.headers["content-disposition"]), /^attachment; filename="Constancia Ana Pena Solis Control de accesos\.pdf"/);
    assert.match(String((await as(person).get(`/certificates/${first.id}/pdf`)).headers["content-disposition"]), /^inline;/);
    assert.equal((await pdfPages(pdf.raw)).length, 1);
    // En la app se ve la misma hoja. A quien no le toca, tampoco la imagen.
    const image = await as(person).get(`/certificates/${first.id}/image`);
    assert.deepEqual([image.status, image.headers["content-type"]], [200, "image/webp"]);
    const { format, width, height } = await sharp(image.raw).metadata();
    assert.deepEqual([format, width, height], ["webp", 1584, 1224]);
    const other = await app.user();
    assert.equal((await as(other).get(`/certificates/${first.id}/image`)).status, (await as(other).get(`/certificates/${first.id}`)).status);
    assert.notEqual((await as(other).get(`/certificates/${first.id}/image`)).status, 200);

    const valid = await verify(first.verificationCode);
    assert.equal(valid.result, "VALID");
    assert.deepEqual([valid.certificate!.personName, valid.certificate!.courseTitle, valid.certificate!.folio], ["Ana Peña Solís", "Control de accesos", first.folio]);

    const revoke = (reason?: string) => as(admin).post(`/certificates/${first.id}/revoke`, { reason });
    assert.equal((await revoke()).status, 400);
    assert.equal((await revoke("  mal ")).body.fields.reason, "Escribe al menos 5 caracteres.");
    // Dos a la vez y una más después: vale el primer motivo y sale un solo aviso.
    const [one, two] = await Promise.all([revoke("Nombre equivocado"), revoke("Nombre equivocado")]);
    const late = await revoke("Otro motivo distinto");
    assert.deepEqual([one.status, two.status, late.status], [200, 200, 200]);
    assert.deepEqual([late.body.status, late.body.revokeReason], ["REVOKED", "Nombre equivocado"]);
    assert.deepEqual(
      (await notices(person)).map((notice) => notice.kind),
      ["CERTIFICATE", "CERTIFICATE"]
    );
    assert.equal((await audits("CERTIFICATE_REVOKED", person.id)).length, 1);

    // Ya no se baja, ni su dueño ni TSC, y se explica por qué.
    for (const user of [person, admin]) {
      const blocked = await as(user).get(`/certificates/${first.id}/pdf`);
      assert.deepEqual([blocked.status, blocked.body.code], [410, "REVOKED"]);
      assert.match(blocked.body.error, /Motivo: Nombre equivocado\./);
      assert.equal((await as(user).get(`/certificates/${first.id}/image`)).status, 410);
    }
    assert.equal((await as(person).get(`/certificates/${first.id}`)).body.revokeReason, "Nombre equivocado");
    // A quien la comprueba no se le dice de quién era.
    assert.deepEqual(await verify(first.verificationCode), { result: "REVOKED", certificate: null });

    const second = await issue(admin, person, course.id);
    assert.notEqual(second.folio, first.folio);
    assert.equal((await verify(second.folio)).result, "VALID");
    assert.equal((await verify(first.folio)).result, "REVOKED");
    const old = await as(admin).get(`/certificates/${first.id}`);
    assert.deepEqual([old.body.status, old.body.current], ["REVOKED", false]);
    const [issued] = await audits("CERTIFICATE_ISSUED_BY_ADMIN", person.id);
    assert.equal(issued!.summary, `Emitió la constancia de "Control de accesos" de Ana Peña Solís, folio ${first.folio}.`);
  });

  test("sin acreditar no se emite, ni a uno mismo, y tres emisiones a la vez dejan una", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const course = await app.course();
    const person = await app.user();
    await app.enroll(person.id, course.id, { status: "ACTIVE", progressPercent: 50 });
    const expired = await graduate(course.id, undefined, { status: "ACTIVE", completedAt: null, accreditedUntil: daysFromNow(-1) });
    for (const user of [person, admin, expired]) {
      const response = await as(admin).post("/certificates", { userId: user.id, courseId: course.id });
      assert.deepEqual([response.status, response.body.code], [409, "NOT_ACCREDITED"]);
    }
    const plain = await app.course({ certificateEnabled: false });
    const off = await as(admin).post("/certificates", { userId: (await graduate(plain.id)).id, courseId: plain.id });
    assert.equal(off.status, 409);
    assert.match(off.body.error, /no entrega constancia/);

    const ready = await graduate(course.id);
    const answers = await Promise.all([1, 2, 3].map(() => as(admin).post("/certificates", { userId: ready.id, courseId: course.id })));
    assert.deepEqual(answers.map((answer) => answer.status).sort(), [201, 409, 409]);
    assert.equal(await prisma.certificate.count({ where: { userId: ready.id } }), 1);
    assert.equal((await notices(ready)).length, 1);
  });

  test("quien imparte un curso no firma su propia constancia: la emite otra persona", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const teacher = await app.user({ name: "Inés Prado", roles: ["TEACHER", "STUDENT"], permissions: ["CERTIFICATES_ISSUE"] });
    const guard = await app.user({ name: "Ana Peña" });
    const course = await app.course({ title: "Rondines", teacherId: teacher.id, lessons: 1 });
    for (const person of [teacher, guard]) {
      await app.enroll(person.id, course.id);
      assert.equal((await as(person).post(`/lessons/${course.lessonIds[0]}/complete`)).status, 200);
    }
    const given = (person: TestUser) => prisma.certificate.findMany({ where: { userId: person.id } });
    const signers = async (id: string) =>
      (await as(admin).get(`/certificates/${id}`)).body.signatories.map((item: { name: string }) => item.name) as string[];
    const [hers] = await given(guard);
    assert.ok((await signers(hers!.id)).includes("Inés Prado"));

    // Acreditó como cualquiera, pero su constancia espera a que alguien más la revise.
    assert.deepEqual(await given(teacher), []);
    const { body: pending } = await as(admin).get("/certificates/pending");
    assert.ok(pending.some((row: PendingCertificate) => row.person.id === teacher.id && row.course.id === course.id));
    assert.equal((await as(teacher).post("/certificates", { userId: teacher.id, courseId: course.id })).status, 403);
    const own = await issue(admin, teacher, course.id);
    assert.equal((await signers(own.id)).includes("Inés Prado"), false);

    // Cambiar por fuera de la app quién la firma también se nota.
    const signatories = [{ name: "Otra Persona", jobTitle: "Dirección" }];
    await prisma.certificate.update({ where: { id: hers!.id }, data: { snapshot: { ...(hers!.snapshot as object), signatories } } });
    assert.deepEqual([(await verify(hers!.verificationCode)).result, (await verify(own.verificationCode)).result], ["NOT_FOUND", "VALID"]);
  });

  test("cada quien ve la suya, y el instructor las de su gente", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const teacher = await app.user({ roles: ["TEACHER"] });
    const issuer = await app.user({ roles: ["TEACHER"], permissions: ["PEOPLE_VIEW", "CERTIFICATES_ISSUE"] });
    const [mine, issued, other] = await Promise.all([
      app.course({ teacherId: teacher.id }),
      app.course({ teacherId: issuer.id }),
      app.course()
    ]);
    const student = await graduate(mine.id, "Bruno Díaz");
    const stranger = await graduate(other.id, "Carla Ruiz");
    const own = await issue(admin, student, mine.id);
    const foreign = await issue(admin, stranger, other.id);

    assert.equal((await as(null).get(`/certificates/${own.id}`)).status, 401);
    assert.equal((await as(student).get(`/certificates/${own.id}`)).body.folio, own.folio);
    for (const [user, id, status] of [
      [student, foreign.id, 404],
      [teacher, own.id, 200],
      [teacher, foreign.id, 404],
      [admin, foreign.id, 200]
    ] as const) {
      assert.equal((await as(user).get(`/certificates/${id}`)).status, status);
      assert.equal((await as(user).get(`/certificates/${id}/pdf`)).status, status);
    }
    // El filtro le ofrece los servicios de la gente de esas constancias, aunque no los administre.
    const [near, far] = [await app.service({ name: "Caseta Norte" }), await app.service({ name: "Caseta Sur" })];
    await prisma.serviceAssignment.createMany({ data: [{ userId: student.id, serviceId: near.id }, { userId: stranger.id, serviceId: far.id }] });
    const services = async (user: typeof teacher) => (await as(user).get("/certificates/services")).body.map((item: CertificateService) => item.name);
    assert.deepEqual(await services(teacher), ["Caseta Norte"]);
    assert.deepEqual((await services(admin)).filter((name: string) => name.startsWith("Caseta")), ["Caseta Norte", "Caseta Sur"]);
    assert.equal((await as(student).get("/certificates/services")).status, 403);
    const listed = await as(teacher).get("/certificates");
    assert.deepEqual(listed.body.items.map((row: CertificateRow) => row.folio), [own.folio]);

    // Sin permiso no se hace nada, y eso se dice antes de revisar los datos.
    for (const user of [student, teacher]) {
      assert.equal((await as(user).get("/certificates/pending")).status, 403);
      for (const target of ["/certificates", `/certificates/${own.id}/revoke`, "/certificates/track", "/certificates/print"]) {
        assert.equal((await as(user).post(target)).status, 403, target);
      }
    }
    assert.equal((await as(student).get("/certificates")).status, 403);

    // Con permiso, un instructor emite las de sus cursos y no toca las demás.
    const ready = await graduate(issued.id, "Diego Luna");
    await graduate(other.id, "Elena Paz");
    const pending = await as(issuer).get("/certificates/pending");
    assert.deepEqual(pending.body.map((row: PendingCertificate) => row.person.name), ["Diego Luna"]);
    await issue(issuer, ready, issued.id);
    assert.equal((await as(issuer).post("/certificates", { userId: stranger.id, courseId: other.id })).status, 404);
    assert.equal((await as(issuer).post(`/certificates/${foreign.id}/revoke`, { reason: "No es de mi curso" })).status, 404);
    assert.equal((await as(issuer).post("/certificates/track", { ids: [foreign.id], step: "PRINTED" })).status, 404);
    assert.equal((await as(issuer).post("/certificates/print", { ids: [foreign.id] })).status, 404);
  });

  test("lo que ya se entregó no cambia aunque después cambien la persona, el curso, la plantilla o quien firma", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const teacher = await app.user({ name: "Luz Mora", roles: ["TEACHER"] });
    const course = await app.course({ title: "Uso de radio", teacherId: teacher.id });
    const template = await prisma.certificateTemplate.create({
      data: { name: "Radio", body: { title: "Reconocimiento", legend: "Por concluir {{curso}} con {{calificacion}}", backgroundAssetId: null } }
    });
    await prisma.certificateTemplateCourse.create({ data: { templateId: template.id, courseId: course.id } });
    const signatory = await prisma.signatory.create({ data: { name: "Raúl Vega", jobTitle: "Dirección" } });
    const person = await graduate(course.id, "Fabiola Ríos");
    const row = await issue(admin, person, course.id);
    const before = await pdfPages((await as(person).get(`/certificates/${row.id}/pdf`)).raw);

    await prisma.user.update({ where: { id: person.id }, data: { displayName: "Fabiola R." } });
    await prisma.user.update({ where: { id: teacher.id }, data: { displayName: "Luz M." } });
    await prisma.course.update({ where: { id: course.id }, data: { title: "Radio y comunicación", certificateHours: 90 } });
    await prisma.lesson.deleteMany({ where: { courseId: course.id } });
    await prisma.signatory.delete({ where: { id: signatory.id } });
    await prisma.certificateTemplate.delete({ where: { id: template.id } });

    const now = await as(person).get(`/certificates/${row.id}`);
    assert.deepEqual(
      [now.body.personName, now.body.course.title, now.body.topics, now.body.signatories.map((item: { name: string }) => item.name)],
      ["Fabiola Ríos", "Uso de radio", ["Clase 1", "Clase 2"], ["Luz Mora", "Raúl Vega"]]
    );
    assert.deepEqual(await pdfPages((await as(person).get(`/certificates/${row.id}/pdf`)).raw), before);
  });

  test("se comprueba con el código o el folio, como lo escriban, o con la dirección completa", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const course = await app.course({ certificateValidityMonths: 12 });
    const person = await graduate(course.id, "Gael Ortiz");
    const row = await issue(admin, person, course.id);
    const written = [
      row.verificationCode.toLowerCase(),
      row.verificationCode.replaceAll("-", ""),
      ` ${row.verificationCode.replaceAll("-", " ")} `,
      row.verifyUrl,
      `${row.verifyUrl}?origen=${"correo".repeat(20)}`,
      row.folio,
      row.folio.toLowerCase().replaceAll("-", " "),
      `Folio: ${row.folio}`,
      `código ${row.verificationCode}`
    ];
    for (const text of written) {
      const check = await verify(text);
      assert.deepEqual([check.result, check.certificate?.folio], ["VALID", row.folio], text);
    }
    // Las de la plataforma anterior llevan otro formato.
    const legacy = await graduate(course.id, "Hilda Nava");
    const old = await issue(admin, legacy, course.id);
    const before = { folio: "WP-1507", verificationCode: "wp-1507-0123456789abcdef01234567", validUntil: daysFromNow(-1) };
    const { issuedAt, snapshot } = await prisma.certificate.findUniqueOrThrow({ where: { id: old.id } });
    const seal = certificateSeal({ ...before, issuedAt, snapshot: readSnapshot(snapshot)! });
    await prisma.certificate.update({ where: { id: old.id }, data: { ...before, seal } });
    for (const text of ["wp-1507-0123456789abcdef01234567", "WP-1507-0123456789ABCDEF01234567", "wp 1507"]) {
      assert.equal((await verify(text)).result, "EXPIRED", text);
    }
    // Los folios de antes van numerados: por folio sale el nombre a medias y con el código, completo.
    assert.equal((await verify("wp-1507")).certificate!.personName, "Hilda N.");
    assert.equal((await verify("wp-1507-0123456789abcdef01234567")).certificate!.personName, "Hilda Nava");
    // Lo que alguien cambió por fuera de la app deja de comprobarse como bueno.
    await prisma.certificate.update({ where: { id: old.id }, data: { snapshot: { ...(snapshot as object), personName: "Otra Persona" } } });
    assert.equal((await verify("wp-1507-0123456789abcdef01234567")).result, "NOT_FOUND");
    for (const text of ["TSC-20260101-ZZZZZZ", "no existe", "---", "%", "\u0000", "https://ejemplo.com/verificar/"]) {
      assert.deepEqual(await verify(text), { result: "NOT_FOUND", certificate: null }, text);
    }
  });

  test("nadie recorre folios, y escanear códigos nunca se bloquea", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const course = await app.course();
    const row = await issue(admin, await graduate(course.id), course.id);
    const ip = "10.9.9.9";
    for (let number = 1; number <= 30; number += 1) {
      assert.equal((await verify(`WP-${number}`, ip)).result, "NOT_FOUND");
    }
    const blocked = await app.server.inject({ url: `/certificates/verify/${row.folio}`, remoteAddress: ip });
    assert.deepEqual([blocked.statusCode, blocked.json().code], [429, "TOO_MANY"]);
    assert.match(blocked.json().error, /Escanea el código QR/);
    assert.equal((await verify(row.verificationCode, ip)).result, "VALID");
    assert.equal((await verify(row.folio, "10.9.9.10")).result, "VALID");
  });

  test("la lista busca por nombre, folio y curso, y combina filtros", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const manager = await app.user({ roles: ["TEACHER"] });
    const [access, radio] = [await app.course({ title: "Accesos Norte" }), await app.course({ title: "Extinción Norte" })];
    const service = await app.service({ managerIds: [manager.id] });
    const [ines, joel] = [await graduate(access.id, "Inés Zamudio"), await graduate(access.id, "Joel Zamudio")];
    await app.enroll(ines.id, radio.id, { status: "COMPLETED", completedAt: new Date(), accreditedAt: new Date() });
    await prisma.serviceAssignment.create({ data: { userId: joel.id, serviceId: service.id } });
    const a = await issue(admin, ines, access.id);
    const b = await issue(admin, joel, access.id);
    const c = await issue(admin, ines, radio.id);
    await prisma.certificate.update({ where: { id: c.id }, data: { issuedAt: new Date("2026-03-10T05:30:00Z") } });
    await prisma.user.update({ where: { id: ines.id }, data: { displayName: "Inés Zamudio Lara" } });

    const list = async (query: string, user = admin): Promise<string[]> => {
      const response = await as(user).get(`/certificates?${query}`);
      assert.equal(response.status, 200, JSON.stringify(response.body));
      return response.body.items.map((row: CertificateRow) => row.id);
    };
    assert.deepEqual(await list("search=zamudio"), [b.id, a.id, c.id]);
    assert.deepEqual(await list("search=ines%20lara%20accesos"), [a.id]);
    assert.deepEqual(await list(`search=${a.folio.toLowerCase()}`), [a.id]);
    assert.deepEqual(await list(`search=${a.folio.replaceAll("-", "")}`), [a.id]);
    assert.deepEqual(await list("search=extincion%20norte"), [c.id]);
    assert.deepEqual(await list(`search=zamudio&courseId=${access.id}&serviceId=${service.id}`), [b.id]);
    assert.deepEqual(await list(`clientId=${service.clientId}`), [b.id]);
    assert.deepEqual(await list("search=%25"), []);
    // El 10 de marzo a las 5:30 en hora universal todavía es 9 en México.
    assert.deepEqual(await list("search=zamudio&from=2026-03-09&to=2026-03-09"), [c.id]);
    assert.equal((await as(admin).get("/certificates?from=2026-03-10&to=2026-03-01")).status, 400);

    // Cada una sale solo en la etapa en la que va.
    const steps = ["PRINTED", "SIGNED", "DELIVERED"];
    for (const step of steps) {
      await as(admin).post("/certificates/track", { ids: [a.id], step });
      const found = await Promise.all(steps.map((stage) => list(`search=zamudio&stage=${stage}`)));
      assert.deepEqual(found, steps.map((stage) => (stage === step ? [a.id] : [])));
    }
    await as(admin).post(`/certificates/${b.id}/revoke`, { reason: "Curso equivocado" });
    assert.deepEqual(await list("search=zamudio&stage=ISSUED"), [c.id]);
    assert.deepEqual(await list("search=zamudio&status=REVOKED"), [b.id]);

    // Cuántas hay en cada paso no cambia con el paso que se está viendo, y sí con lo demás.
    const counts = async (query: string) => (await as(admin).get(`/certificates?${query}`)).body.counts;
    const all = { ISSUED: 1, PRINTED: 0, SIGNED: 0, DELIVERED: 1, REVOKED: 1 };
    assert.deepEqual(await counts("search=zamudio"), all);
    assert.deepEqual(await counts("search=zamudio&stage=PRINTED"), all);
    const inCourse = await as(admin).get(`/certificates?courseId=${access.id}&status=REVOKED`);
    assert.deepEqual([inCourse.body.total, inCourse.body.counts], [1, { ...all, ISSUED: 0 }]);

    const page = await as(admin).get("/certificates?search=zamudio&pageSize=2&page=2");
    assert.deepEqual([page.body.total, page.body.page, page.body.items.length], [3, 2, 1]);
    // Quien está a cargo del servicio ve la de su gente.
    assert.deepEqual(await list("search=zamudio", manager), [b.id]);
  });

  test("el papel avanza por pasos, se corrige y guarda quién entregó", async () => {
    const admin = await app.user({ name: "Admin Dos", roles: ["ADMIN"] });
    const course = await app.course({ title: "Rondines" });
    const people = [await graduate(course.id, "Karla Vega"), await graduate(course.id, "Leo Sosa")];
    const [first, second] = [await issue(admin, people[0]!, course.id), await issue(admin, people[1]!, course.id)];
    const ids = [first.id, second.id];
    const track = (body: object) => as(admin).post("/certificates/track", body);
    const stored = (id: string) => prisma.certificate.findUniqueOrThrow({ where: { id } });

    assert.deepEqual((await track({ ids: [first.id], step: "PRINTED" })).body, { updated: 1 });
    const printed = (await stored(first.id)).printedAt!;
    // Entregar marca lo que faltaba antes, y lo ya marcado conserva su fecha.
    assert.deepEqual((await track({ ids: [...ids, first.id], step: "DELIVERED", note: " La recibió en oficina " })).body, { updated: 2 });
    const delivered = await stored(first.id);
    assert.deepEqual(delivered.printedAt, printed);
    assert.ok(delivered.signedAt && delivered.deliveredAt);
    assert.deepEqual([delivered.deliveredById, delivered.deliveryNote], [admin.id, "La recibió en oficina"]);
    assert.deepEqual((await track({ ids, step: "DELIVERED" })).body, { updated: 0 });
    const row = (await as(admin).get(`/certificates?search=karla%20rondines`)).body.items[0] as CertificateRow;
    assert.deepEqual([row.stage, row.deliveryNote], ["DELIVERED", "La recibió en oficina"]);

    // Quitar la firma quita la entrega, y compartir con el cliente va aparte.
    assert.deepEqual((await track({ ids: [first.id], step: "CLIENT_SHARED" })).body, { updated: 1 });
    assert.deepEqual((await track({ ids: [first.id], step: "SIGNED", undo: true })).body, { updated: 1 });
    const undone = await stored(first.id);
    assert.deepEqual([undone.signedAt, undone.deliveredAt, undone.deliveredById, undone.deliveryNote], [null, null, null, null]);
    assert.ok(undone.printedAt && undone.clientSharedAt);

    // Queda en la historia de cada persona. Lo que no cambió nada no se anota.
    const history = await prisma.auditEvent.findMany({
      where: { action: "CERTIFICATE_TRACKED", metadata: { path: ["userIds"], array_contains: people[0]!.id } },
      orderBy: { createdAt: "asc" }
    });
    assert.deepEqual(
      history.map((event) => event.summary.replace(/\d+ \w+ \d{4}/, "HOY")),
      [
        `Marcó como impresa la constancia de "Rondines" de Karla Vega, folio ${first.folio}.`,
        `Marcó como entregadas 2 constancias: ${first.folio} y ${second.folio}. Nota: La recibió en oficina.`,
        `Marcó como compartida con el cliente la constancia de "Rondines" de Karla Vega, folio ${first.folio}.`,
        `Quitó la marca de firmada, puesta el HOY, a la constancia de "Rondines" de Karla Vega, folio ${first.folio}.`
      ]
    );

    // Se imprimen juntas, una por hoja y en el orden en que se pidieron.
    const alone = await pdfPages((await as(admin).get(`/certificates/${second.id}/pdf?variant=print`)).raw);
    const together = await as(admin).post("/certificates/print", { ids: [second.id, first.id] });
    assert.deepEqual([together.status, together.headers["content-type"]], [200, "application/pdf"]);
    const pages = await pdfPages(together.raw);
    assert.equal(pages.length, 2);
    assert.equal(pages[0], alone[0]);

    await as(admin).post(`/certificates/${second.id}/revoke`, { reason: "Nombre equivocado" });
    for (const response of [await track({ ids, step: "SIGNED" }), await as(admin).post("/certificates/print", { ids })]) {
      assert.deepEqual([response.status, response.body.code], [410, "REVOKED"]);
      assert.match(response.body.error, new RegExp(second.folio));
    }
    assert.equal((await track({ ids: [first.id, "no-existe"], step: "SIGNED" })).status, 404);
    assert.equal((await stored(first.id)).signedAt, null);
    assert.equal((await as(admin).post("/certificates/print", { ids: Array.from({ length: 101 }, (_, n) => `c${n}`) })).status, 400);
  });

  test("lo que sale pendiente se puede emitir, también a quien ya está renovando", async () => {
    const admin = await app.user({ roles: ["ADMIN"] });
    const course = await app.course({ title: "Primeros auxilios" });
    const off = await app.course({ certificateEnabled: false });
    const waiting = await graduate(course.id, "Mara Gil", { accreditedAt: daysFromNow(-30), completedAt: daysFromNow(-30) });
    const renewing = await graduate(course.id, "Noé Lira", { accreditedAt: daysFromNow(-20), completedAt: daysFromNow(-20) });
    // A estos no les toca: en pausa, vencido, de un curso que no la entrega y con la cuenta desactivada.
    await graduate(course.id, "Olga Tapia", { status: "SUSPENDED" });
    await graduate(course.id, "Pablo Cruz", { accreditedUntil: daysFromNow(-1) });
    await graduate(off.id, "Quique Mena");
    const left = await graduate(course.id, "Rita Soto");
    await prisma.user.update({ where: { id: left.id }, data: { status: "DISABLED" } });

    const waitingFor = async (): Promise<PendingCertificate[]> => {
      const { body } = await as(admin).get("/certificates/pending");
      return body.filter((row: PendingCertificate) => row.course.id === course.id || row.course.id === off.id);
    };
    const pending = async () => (await waitingFor()).map((row) => row.person.name);
    assert.deepEqual(await pending(), ["Mara Gil", "Noé Lira"]);

    const first = await issue(admin, renewing, course.id);
    assert.deepEqual(await pending(), ["Mara Gil"]);
    // Al renovar conserva la que tiene. Si se la revocan, vuelve a faltarle la de esa vuelta.
    const enrollment = await prisma.enrollment.findFirstOrThrow({ where: { userId: renewing.id } });
    await prisma.$transaction((tx) =>
      renewEnrollment(tx, { enrollmentId: enrollment.id, reason: "Está por vencer", closedById: admin.id, now: new Date() })
    );
    assert.deepEqual(await pending(), ["Mara Gil"]);
    await as(admin).post(`/certificates/${first.id}/revoke`, { reason: "Nombre equivocado" });
    // Se dice por qué se le revocó, para que no salga otra igual sin haberlo corregido.
    assert.deepEqual(
      (await waitingFor()).map((row) => [row.person.name, row.revoked?.folio, row.revoked?.reason]),
      [["Mara Gil", undefined, undefined], ["Noé Lira", first.folio, "Nombre equivocado"]]
    );
    await issue(admin, renewing, course.id);
    await issue(admin, waiting, course.id);
    assert.deepEqual(await pending(), []);
    // Termina la vuelta nueva y le toca otra constancia. La anterior queda como historia.
    await prisma.enrollment.update({
      where: { id: enrollment.id },
      data: { status: "COMPLETED", completedAt: new Date(), accreditedAt: new Date() }
    });
    // Aquella revocada era de la acreditación anterior.
    assert.deepEqual((await waitingFor()).map((row) => [row.person.name, row.revoked]), [["Noé Lira", null]]);
    await issue(admin, renewing, course.id);
    const all = (await as(admin).get("/certificates?search=noe%20lira")).body.items as CertificateRow[];
    assert.deepEqual(all.map((row) => [row.status, row.current]), [["ISSUED", true], ["ISSUED", false], ["REVOKED", false]]);
  });
}
