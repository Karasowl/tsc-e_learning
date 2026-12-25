import assert from "node:assert/strict";
import { test } from "node:test";
import type { CourseAdminRow, CourseEditor, CourseOption, LessonEditor, Page } from "../contract.js";
import { storedSize } from "../lib/storage.js";
import { endOfLocalDay } from "../lib/time.js";
import { startApp, type ApiResponse, type TestUser } from "../test/harness.js";
import { png } from "../test/images.js";

const PNG = png(400, 300).bytes;
const cover = { name: "portada.png", type: "image/png", bytes: PNG };
const pdf = (name: string) => ({ name, type: "application/pdf", bytes: Buffer.from("%PDF-1.7\ncontenido de prueba") });

const app = await startApp();
if (app) {
  const { prisma } = app;
  const admin = await app.user({ roles: ["ADMIN"], name: "Marta Ríos" });
  const newTeacher = (name: string) => app.user({ roles: ["TEACHER"], name });
  const draft = { status: "DRAFT", publishedAt: null } as const;

  const editor = async (user: TestUser, courseId: string): Promise<CourseEditor> =>
    (await app.as(user).get(`/admin/courses/${courseId}`)).body;
  const shape = (course: CourseEditor) => course.modules.map((module) => [module.title, ...module.lessons.map((lesson) => lesson.title)]);
  const lessonsOf = (course: CourseEditor) => course.modules.flatMap((module) => module.lessons);
  const complete = (user: TestUser, lessonId: string | undefined) => app.as(user).post(`/lessons/${lessonId}/complete`);
  const enrollment = (user: TestUser, courseId: string) =>
    prisma.enrollment.findUnique({ where: { userId_courseId: { userId: user.id, courseId } } });
  const notices = (user: TestUser) => prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  const history = async (courseId: string) =>
    (await prisma.auditEvent.findMany({ where: { targetId: courseId }, orderBy: { createdAt: "asc" } })).map((event) => event.summary);
  const refused = ({ status, body }: ApiResponse) => [status, body.code];
  /** Lo que ocupa en el disco, o null si ya no está. */
  const onDisk = async (assetId: string, storageKey: string) =>
    (await prisma.asset.count({ where: { id: assetId } })) === 0 ? await storedSize(storageKey) : "sigue anotado";
  const keyOf = async (assetId: string) => (await prisma.asset.findUniqueOrThrow({ where: { id: assetId } })).storageKey;

  test("un curso nace con sus secciones, se llena y se publica cuando ya no le falta nada", async () => {
    const [teacher, guard] = [await newTeacher("Laura Méndez"), await app.user()];
    const api = app.as(teacher);
    const input = { title: " Rondines nocturnos ", kind: "COURSE", excerpt: "", serviceLine: "Industria" };
    // Un doble toque en "Crear" hace un solo curso.
    const twins = await Promise.all([api.post("/admin/courses", input), api.post("/admin/courses", input)]);
    assert.deepEqual(twins.map((item) => [item.status, item.body.id]), [[201, twins[0].body.id], [201, twins[0].body.id]]);
    const course: CourseEditor = twins[0].body;
    const url = `/admin/courses/${course.id}`;
    assert.deepEqual(
      [course.title, course.status, course.teacher?.name, course.audience, course.defaultDueDays, course.excerpt, course.serviceLine],
      ["Rondines nocturnos", "DRAFT", "Laura Méndez", "SELECTED", 15, null, "Industria"]
    );
    assert.deepEqual(shape(course), [["Introducción"], ["Desarrollo"], ["Antes del examen"]]);
    assert.deepEqual([course.canEdit, course.canPublish, course.people], [true, true, 0]);

    const publish = () => api.post(`${url}/publish`);
    const empty = await publish();
    assert.deepEqual([...refused(empty), empty.body.fields], [409, "INCOMPLETE", { structure: "Agrega al menos una clase" }]);
    const add = async (title: string, section: number, more: object = {}): Promise<LessonEditor> =>
      (await api.post(`${url}/lessons`, { title, moduleId: course.modules[section]!.id, ...more })).body;
    const first = await add("Qué es un rondín", 0, { body: "Se recorre todo el perímetro.\n\nSin prisa.", minutes: 12.5 });
    assert.deepEqual([first.body, first.minutes], ["<p>Se recorre todo el perímetro.</p><p>Sin prisa.</p>", 12.5]);
    const second = await add("Puntos de control", 1);
    const missing = await publish();
    assert.equal(missing.body.error, 'Todavía no se puede publicar. La clase "Puntos de control" está vacía.');
    assert.deepEqual(missing.body.fields, { [`lesson:${second.id}`]: 'La clase "Puntos de control" está vacía' });
    await api.put(`/admin/lessons/${second.id}`, { videoUrl: "https://youtu.be/abcdefghijk" });

    const service = await app.service({ courseIds: [course.id] });
    await prisma.serviceAssignment.create({ data: { serviceId: service.id, userId: guard.id } });
    const both = await Promise.all([publish(), publish()]);
    assert.deepEqual(both.map(({ status, body }) => [status, body.status, body.version, body.people]), [
      [200, "PUBLISHED", 1, 1],
      [200, "PUBLISHED", 1, 1]
    ]);
    assert.equal((await notices(guard)).length, 1);
    const seen = (await app.as(guard).get(`/courses/${course.id}`)).body.modules.flatMap((module: { lessons: object[] }) => module.lessons);
    assert.deepEqual(seen.map((lesson: { kind: string }) => lesson.kind), ["TEXT", "VIDEO"]);

    await complete(guard, first.id);
    await complete(guard, second.id);
    // En la constancia salen las clases: "Desarrollo" no le dice a nadie qué aprendió.
    const { snapshot } = await prisma.certificate.findFirstOrThrow({ where: { userId: guard.id } });
    assert.deepEqual((snapshot as { topics: string[] }).topics, ["Qué es un rondín", "Puntos de control"]);

    // Retirarlo y archivarlo no le quita nada a nadie, y al volver sube de versión.
    assert.equal((await api.post(`${url}/unpublish`)).body.status, "DRAFT");
    assert.equal((await api.post(`${url}/archive`)).body.status, "ARCHIVED");
    assert.deepEqual(refused(await publish()), [409, "ARCHIVED"]);
    assert.equal((await api.post(`${url}/restore`)).body.status, "DRAFT");
    assert.equal((await publish()).body.version, 2);
    assert.equal((await enrollment(guard, course.id))?.status, "COMPLETED");
    assert.deepEqual(await history(course.id), [
      'Creó el curso "Rondines nocturnos".',
      'Hizo cambios al contenido de "Rondines nocturnos".',
      'Publicó "Rondines nocturnos", versión 1, y se asignó a 1 colaborador.',
      'Retiró "Rondines nocturnos": estaba publicado y quedó en borrador.',
      'Archivó "Rondines nocturnos", que estaba en borrador.',
      'Restauró "Rondines nocturnos": estaba archivado y quedó en borrador.',
      'Publicó "Rondines nocturnos", versión 2.'
    ]);
  });

  test("al archivarlo su gente queda en pausa, y al volver a publicarlo retoma donde iba", async () => {
    const course = await app.course({ title: "Extintores" });
    const service = await app.service({ courseIds: [course.id] });
    const [halfway, late, done, stopped, moved] = [await app.user(), await app.user(), await app.user(), await app.user(), await app.user()];
    const day = (days: number) => new Date(Date.now() + days * 86_400_000);
    await app.enroll(halfway.id, course.id, { expiresAt: day(5), dueDays: 15 });
    await app.enroll(late.id, course.id, { expiresAt: day(-3), dueDays: 10, status: "EXPIRED", reinforcementPending: true });
    await app.enroll(done.id, course.id, { status: "COMPLETED", completedAt: day(-9), accreditedAt: day(-9), progressPercent: 100 });
    await app.enroll(stopped.id, course.id, { status: "SUSPENDED", pauseReason: "MANUAL" });
    await app.enroll(moved.id, course.id, { serviceId: service.id });
    await prisma.serviceAssignment.create({ data: { serviceId: service.id, userId: moved.id } });
    await complete(halfway, course.lessonIds[0]);
    const before = await enrollment(halfway, course.id);
    const state = async (user: TestUser) => {
      const row = await enrollment(user, course.id);
      return [row?.status, row?.pauseReason];
    };
    const listed = async (user: TestUser) => (await app.as(user).get("/me/courses")).body.length;
    const step = (name: string) => app.as(admin).post(`/admin/courses/${course.id}/${name}`);

    assert.equal((await step("archive")).body.status, "ARCHIVED");
    for (const user of [halfway, late, moved]) {
      assert.deepEqual([await state(user), await listed(user)], [["SUSPENDED", "COURSE_ARCHIVED"], 0]);
    }
    assert.deepEqual([await state(done), await listed(done)], [["COMPLETED", null], 1]);
    assert.equal((await history(course.id)).at(-1), 'Archivó "Extintores", que estaba publicado. Quedó en pausa para 3 colaboradores.');
    // Mientras estaba archivado salió del servicio que lo pedía.
    assert.equal((await app.as(admin).put(`/people/${moved.id}`, { name: moved.displayName, serviceId: null })).status, 200);
    assert.deepEqual(await state(moved), ["SUSPENDED", "LEFT_SERVICE"]);

    await step("restore");
    assert.deepEqual(await state(halfway), ["SUSPENDED", "COURSE_ARCHIVED"]);
    assert.equal((await step("publish")).status, 200);
    const after = await enrollment(halfway, course.id);
    assert.deepEqual([after?.status, after?.expiresAt, Number(after?.progressPercent)], ["ACTIVE", endOfLocalDay(before!.expiresAt!), 50]);
    const again = await enrollment(late, course.id);
    assert.deepEqual([again?.status, again?.expiresAt, again?.reinforcementPending], ["ACTIVE", endOfLocalDay(new Date(), 10), false]);
    assert.deepEqual([await state(done), await state(stopped)], [["COMPLETED", null], ["SUSPENDED", "MANUAL"]]);
    assert.deepEqual(await state(moved), ["SUSPENDED", "LEFT_SERVICE"]);
  });

  test("las consignas de un servicio nacen con guía y no se publican mientras quede algo de ella", async () => {
    const [manager, guard] = [await newTeacher("Óscar Peña"), await app.user()];
    const [service, foreign] = [await app.service({ name: "Planta Norte", managerIds: [manager.id] }), await app.service()];
    await prisma.serviceAssignment.create({ data: { serviceId: service.id, userId: guard.id } });
    const api = app.as(manager);
    const create = (more: object) => api.post("/admin/courses", { title: "", kind: "SITE_ORDERS", ...more });
    const homeless = await create({});
    assert.deepEqual([homeless.status, homeless.body.fields], [400, { serviceId: "Elige un servicio." }]);
    assert.equal((await create({ serviceId: foreign.id })).status, 404);

    const { status, body: course } = (await create({ serviceId: service.id, audience: "EVERYONE" })) as ApiResponse<CourseEditor>;
    assert.deepEqual([status, course.title, course.audience], [201, "Consignas de Planta Norte", "SERVICE"]);
    assert.deepEqual(course.services.map((item) => item.name), ["Planta Norte"]);
    assert.deepEqual(shape(course), [
      [
        "Consignas",
        "Accesos y horarios",
        "Quién autoriza entradas",
        "A quién se reporta",
        "Quién no puede darle órdenes",
        "Emergencias y teléfonos",
        "Trato y frases exactas",
        "Tareas que no le tocan",
        "Consignas temporales"
      ]
    ]);
    assert.deepEqual(course.quizzes.map((quiz) => [quiz.title, quiz.status, quiz.questions, quiz.minutes]), [
      ["Examen de consignas", "DRAFT", 0, 20]
    ]);
    const lessons = lessonsOf(course);
    assert.ok(lessons.every((lesson) => lesson.empty));
    const publish = () => api.post(`/admin/courses/${course.id}/publish`);
    const early = await publish();
    assert.deepEqual(refused(early), [409, "INCOMPLETE"]);
    const exam = `quiz:${course.quizzes[0]!.id}`;
    assert.deepEqual(Object.keys(early.body.fields).sort(), [...lessons.map((lesson) => `lesson:${lesson.id}`), exam].sort());

    for (const lesson of lessons) {
      await api.put(`/admin/lessons/${lesson.id}`, { body: `<p>Así se hace: ${lesson.title}.</p>` });
    }
    // Escribir arriba y dejar olvidado abajo un pedazo de la guía tampoco alcanza.
    const [first] = lessons;
    const leftover = "<p>Se entra por la caseta dos.</p><ul><li>Di qué puerta, pluma o caseta usa el personal, las visitas y los proveedores.</li></ul>";
    await api.put(`/admin/lessons/${first!.id}`, { body: leftover });
    const unasked = { [exam]: 'El examen "Examen de consignas" no tiene preguntas' };
    assert.deepEqual((await publish()).body.fields, {
      [`lesson:${first!.id}`]: 'Escribe la clase "Accesos y horarios": todavía trae texto de la guía',
      ...unasked
    });
    await api.put(`/admin/lessons/${first!.id}`, { body: "<p>Se entra por la caseta dos.</p>" });
    assert.deepEqual((await publish()).body.fields, unasked);

    // Publicar el curso y su examen es un solo paso: nadie se acredita sin presentarlo.
    await api.post(`/admin/quizzes/${course.quizzes[0]!.id}/questions`, {
      type: "TRUE_FALSE",
      prompt: "Se entra por la caseta dos.",
      options: [{ label: "Verdadero", correct: true }, { label: "Falso" }]
    });
    const done = await publish();
    assert.deepEqual([done.status, done.body.quizzes[0].status], [200, "PUBLISHED"]);
    assert.equal((await enrollment(guard, course.id))?.status, "ACTIVE");
    assert.equal(
      (await history(course.id)).at(-1),
      'Publicó "Consignas de Planta Norte", versión 1, con su examen "Examen de consignas", y se asignó a 1 colaborador.'
    );
  });

  test("cada quien arma lo suyo, y quien solo consulta no cambia nada", async () => {
    const owner = await newTeacher("Laura Méndez");
    const course = await app.course({ ...draft, teacherId: owner.id });
    const url = `/admin/courses/${course.id}`;
    const [lesson, module] = [`/admin/lessons/${course.lessonIds[0]}`, `/admin/modules/${course.moduleId}`];
    const views = (user: TestUser | null) => [app.as(user).get(url), app.as(user).get(lesson)];
    const changes = (user: TestUser | null) => {
      const { post, put, delete: remove, upload } = app.as(user);
      return [
        put(url, { title: "Otro" }),
        upload(`${url}/cover`, cover),
        put(`${url}/order`, { modules: [] }),
        put(`${url}/prerequisites`, { courseIds: [] }),
        ...["publish", "unpublish", "archive", "restore", "duplicate", "request-review"].map((step) => post(`${url}/${step}`)),
        post(`${url}/return`, { note: "No" }),
        post(`${url}/modules`, { title: "Otra" }),
        put(module, { title: "Otra" }),
        remove(module),
        post(`${url}/lessons`, { title: "Otra" }),
        put(lesson, { title: "Otra" }),
        post(`${lesson}/duplicate`),
        remove(lesson),
        remove(url)
      ];
    };
    const statuses = async (calls: Array<Promise<ApiResponse>>) => [...new Set((await Promise.all(calls)).map((item) => item.status))];
    const before = await editor(owner, course.id);

    const [guard, stranger] = [await app.user(), await newTeacher("Otro instructor")];
    // Ve todo, pero le quitaron los permisos de cursos.
    const reader = await app.user({ roles: ["ADMIN"], permissions: ["PEOPLE_VIEW"] });
    for (const [user, seen, changed] of [
      [null, 401, 401],
      [guard, 403, 403],
      [stranger, 404, 404],
      [reader, 200, 403]
    ] as const) {
      assert.deepEqual([await statuses(views(user)), await statuses(changes(user))], [[seen], [changed]]);
    }
    assert.deepEqual(await editor(owner, course.id), before);
    const { canEdit, canPublish } = await editor(reader, course.id);
    assert.deepEqual([canEdit, canPublish], [false, false]);
    assert.equal((await app.as(reader).post("/admin/courses", { title: "Nuevo", kind: "COURSE" })).status, 403);

    // La administración crea sin ponerse de instructora. Quien solo toca lo suyo queda a cargo.
    const only = await app.user({ roles: ["ADMIN"], name: "Sin todos", permissions: ["COURSES_CREATE"] });
    const teachers = [admin, only].map(async (user) => (await app.as(user).post("/admin/courses", { title: "Nuevo", kind: "COURSE" })).body.teacher);
    assert.deepEqual((await Promise.all(teachers)).map((teacher) => teacher?.name ?? null), [null, "Sin todos"]);
    const forAll = await app.as(admin).post("/admin/courses", { title: "Para todos", kind: "COURSE", audience: "EVERYONE" });
    assert.deepEqual([forAll.status, forAll.body.audience, forAll.body.people], [201, "EVERYONE", 0]);
  });

  test("la lista busca sin acentos, deja al final los archivados y se pagina", async () => {
    const [teacher, other] = [await newTeacher("Óscar Núñez"), await newTeacher("Rosa Vela")];
    const mine = { teacherId: teacher.id };
    const first = await app.course({ ...mine, ...draft, title: "Extintores básicos" });
    const last = await app.course({ ...mine, title: "Evacuación", status: "ARCHIVED" });
    const live = await app.course({ ...mine, title: "Atención a víctimas", serviceLine: "Eventos", defaultDueDays: 7 });
    await app.course({ teacherId: other.id, title: "Ajeno" });
    const secret = await app.course({ ...draft, teacherId: other.id, title: "Ajeno en borrador" });
    await app.service({ name: "Almacén Río", courseIds: [live.id] });
    await app.quiz(live.id, { questions: 4 });

    const list = async (query = "", user = teacher): Promise<Page<CourseAdminRow>> => (await app.as(user).get(`/admin/courses${query}`)).body;
    const titles = async (query: string, user = teacher) => (await list(query, user)).items.map((item) => item.title);
    const { items, total } = await list();
    assert.deepEqual([items.map((item) => item.id), total], [[live.id, first.id, last.id], 3]);
    assert.deepEqual(
      [items[0]!.lessons, items[0]!.questions, items[0]!.pending, items[0]!.serviceNames, items[0]!.canEdit],
      [2, 4, 0, ["Almacén Río"], true]
    );
    assert.deepEqual(await titles("?search=evacuacion"), ["Evacuación"]);
    assert.deepEqual(await titles("?search=RIO%20almacen"), ["Atención a víctimas"]);
    assert.deepEqual(await titles("?search=eventos"), ["Atención a víctimas"]);
    assert.equal((await list("?search=nunez", admin)).total, 3);
    assert.deepEqual(await titles("?status=DRAFT"), ["Extintores básicos"]);
    const returned = await app.course({ ...mine, ...draft, title: "Con comentarios", reviewNote: "Falta el examen" });
    assert.deepEqual([await titles("?status=RETURNED"), (await titles("?status=DRAFT")).length], [["Con comentarios"], 2]);
    await prisma.course.delete({ where: { id: returned.id } });
    assert.deepEqual(await titles("?kind=SITE_ORDERS"), []);
    assert.deepEqual(await titles(`?teacherId=${other.id}`, admin), ["Ajeno en borrador", "Ajeno"]);
    const page = await list("?page=2&pageSize=2");
    assert.deepEqual([page.items.map((item) => item.title), page.total, page.page, page.pageSize], [["Evacuación"], 3, 2, 2]);
    assert.equal((await app.as(teacher).get("/admin/courses?status=NADA")).status, 400);

    const options = async (query: string, user = teacher): Promise<CourseOption[]> => (await app.as(user).get(`/admin/courses/options${query}`)).body;
    assert.deepEqual((await options("")).map((item) => [item.title, item.status]), [
      ["Atención a víctimas", "PUBLISHED"],
      ["Extintores básicos", "DRAFT"]
    ]);
    assert.deepEqual(await options("?published=1&search=victimas"), [
      { id: live.id, title: "Atención a víctimas", kind: "COURSE", status: "PUBLISHED", dueDays: 7, requiresSession: false }
    ]);
    const all = (await options("?published=1", admin)).map((item) => item.id);
    assert.deepEqual([all.includes(live.id), all.includes(secret.id), all.includes(last.id)], [true, false, false]);
  });

  test("quien no puede publicar manda su curso a revisión, y ya publicado no le mete nada", async () => {
    const author = await app.user({ roles: ["TEACHER"], name: "Iván Solís", permissions: ["COURSES_CREATE"] });
    const partial = await app.user({ roles: ["ADMIN"], permissions: ["COURSES_PUBLISH"] });
    const course = await app.course({ ...draft, title: "Radio", teacherId: author.id });
    const url = `/admin/courses/${course.id}`;
    const [mine, hers] = [app.as(author), app.as(admin)];
    await prisma.notification.deleteMany();
    const newest = async (user: TestUser) => (await notices(user)).map(({ title, body, href }) => [title, body, href])[0];
    assert.equal((await editor(author, course.id)).canPublish, false);
    assert.equal((await mine.post(`${url}/publish`)).status, 403);

    const asked = await mine.post(`${url}/request-review`, { note: "Dime si falta algo." });
    assert.deepEqual([asked.status, asked.body.status, asked.body.reviewNote], [200, "IN_REVIEW", "Dime si falta algo."]);
    assert.ok(asked.body.reviewRequestedAt);
    assert.deepEqual((await mine.post(`${url}/request-review`)).body.reviewNote, "Dime si falta algo.");
    assert.deepEqual(await newest(admin), ['"Radio" espera tu revisión', "Lo mandó Iván Solís. Dime si falta algo.", `/gestion/cursos/${course.id}`]);
    // Una sola vez, y solo a quien de verdad lo puede publicar.
    assert.deepEqual([(await notices(admin)).length, (await notices(partial)).length], [1, 0]);

    assert.equal((await hers.post(`${url}/return`, { note: " " })).status, 400);
    const back = await hers.post(`${url}/return`, { note: "Falta el alfabeto." });
    assert.deepEqual([back.body.status, back.body.reviewNote, back.body.reviewRequestedAt], ["DRAFT", "Falta el alfabeto.", null]);
    assert.deepEqual(await newest(author), ['Tu curso "Radio" regresó con comentarios', "Falta el alfabeto.", `/gestion/cursos/${course.id}`]);
    assert.equal((await hers.post(`${url}/return`, { note: "Falta el alfabeto." })).status, 200);
    assert.deepEqual(refused(await hers.post(`${url}/return`, { note: "Otra cosa" })), [409, "NOT_IN_REVIEW"]);

    await mine.post(`${url}/request-review`);
    // Lo que se publica es lo que se leyó: si lo cambió mientras tanto, hay que volver a verlo.
    const seenAt = (await editor(admin, course.id)).updatedAt;
    assert.equal((await mine.put(`/admin/lessons/${course.lessonIds[0]}`, { body: "Otra cosa" })).status, 200);
    assert.deepEqual(refused(await hers.post(`${url}/publish`, { seenAt })), [409, "CHANGED"]);
    const live = await hers.post(`${url}/publish`, { seenAt: (await editor(admin, course.id)).updatedAt });
    assert.deepEqual([live.body.status, live.body.reviewNote, live.body.reviewRequestedAt], ["PUBLISHED", null, null]);
    assert.equal((await newest(author))?.[0], 'Tu curso "Radio" ya está publicado');

    // Lo que cambiara lo verían todos sin que nadie lo revisara.
    const [lessonId] = course.lessonIds;
    const late = await Promise.all([
      mine.put(`/admin/lessons/${lessonId}`, { body: "Algo nuevo" }),
      mine.upload("/assets", pdf("Nuevo.pdf"), { lessonId: lessonId! }),
      mine.post(`${url}/request-review`),
      mine.post(`${url}/archive`)
    ]);
    assert.deepEqual(late.map((item) => item.status), [403, 403, 403, 403]);
    assert.match(late[0].body.error, /Pide que lo regresen a borrador, o duplícalo/);
    assert.equal((await editor(author, course.id)).canEdit, false);
    assert.equal((await mine.post(`${url}/duplicate`)).body.canEdit, true);
  });

  test("cada dato se guarda por su lado, y cambiar a quién le toca lo asigna en ese momento", async () => {
    const [teacher, next, guard] = [await newTeacher("Laura Méndez"), await newTeacher("Rosa Vela"), await app.user()];
    const course = await app.course({ title: "Primeros auxilios", teacherId: teacher.id });
    const url = `/admin/courses/${course.id}`;
    const [api, hers] = [app.as(teacher), app.as(admin)];
    // Dos personas guardan cosas distintas a la vez y no se pisan.
    const both = await Promise.all([
      api.put(url, { objectives: [" Revisar  la escena ", "", "Pedir ayuda"], minutes: 90, certificateHours: 1.5 }),
      hers.put(url, { description: "<p>Hola</p><script>x()</script>", level: "Básico", approvedByName: "Cliente", approvedAt: "2026-12-01" })
    ]);
    assert.deepEqual(both.map((item) => item.status), [200, 200]);
    const saved = await editor(teacher, course.id);
    assert.deepEqual(
      [saved.title, saved.status, saved.version, saved.objectives, saved.minutes, saved.certificateHours],
      ["Primeros auxilios", "PUBLISHED", 1, ["Revisar la escena", "Pedir ayuda"], 90, 1.5]
    );
    assert.deepEqual([saved.description, saved.level, saved.approvedByName, saved.approvedAt?.slice(0, 10)], ["<p>Hola</p>", "Básico", "Cliente", "2026-12-01"]);
    const cleared = (await api.put(url, { objectives: [], description: "", level: " ", minutes: null, approvedAt: null })).body;
    assert.deepEqual([cleared.objectives, cleared.description, cleared.level, cleared.minutes, cleared.approvedAt], [[], null, null, null, null]);
    const wrong = await api.put(url, { title: " ", defaultDueDays: 0, approvedAt: "31/02/2026", audience: "TODOS" });
    assert.deepEqual(wrong.body.fields, {
      title: "Falta este dato.",
      defaultDueDays: "El mínimo es 1.",
      approvedAt: "Escribe la fecha como 31/01/2026.",
      audience: "Elige una de las opciones."
    });

    assert.equal(await enrollment(guard, course.id), null);
    await api.put(url, { audience: "EVERYONE" });
    assert.equal((await enrollment(guard, course.id))?.status, "ACTIVE");

    // Cuándo se evalúa a quien imparte lo decide otra persona.
    const { surveyMode } = await editor(teacher, course.id);
    assert.equal((await api.put(url, { surveyMode: "NEVER" })).status, 403);
    assert.equal((await api.put(url, { surveyMode })).status, 200);
    assert.equal((await hers.put(url, { surveyMode: "NEVER" })).body.surveyMode, "NEVER");

    // Quién lo imparte solo lo cambia la administración, y tiene que ser del personal.
    assert.equal((await api.put(url, { teacherId: next.id })).status, 403);
    assert.equal((await api.put(url, { teacherId: teacher.id })).status, 200);
    assert.deepEqual(Object.keys((await hers.put(url, { teacherId: guard.id })).body.fields), ["teacherId"]);
    assert.equal((await hers.put(url, { teacherId: next.id })).body.teacher.name, "Rosa Vela");
    assert.equal((await api.get(url)).status, 404);
    const [, , audience, change, ...rest] = await history(course.id);
    assert.match(audience!, /^Cambió a quién le toca "Primeros auxilios": antes a quien se le asigne, ahora a todos los colaboradores\. Se asignó a \d+ colaboradores\.$/);
    assert.deepEqual([change, rest], ['Cambió quién imparte "Primeros auxilios": antes Laura Méndez, ahora Rosa Vela.', []]);
  });

  test("duplicar hace un curso aparte, sin gente, y borrar el original no rompe la copia", async () => {
    const teacher = await newTeacher("Laura Méndez");
    const api = app.as(teacher);
    const [before, guard] = [await app.course(), await app.user()];
    const course = await app.course({ ...draft, title: "Extintores", teacherId: teacher.id, approvedByName: "Cliente", audience: "EVERYONE" });
    const url = `/admin/courses/${course.id}`;
    const quiz = await app.quiz(course.id, { questions: 3, title: "Final", timeLimitSec: 90 });
    await prisma.question.update({ where: { id: quiz.questionIds[1]! }, data: { archivedAt: new Date(), position: -1 } });
    await prisma.quizAttempt.create({ data: { quizId: quiz.id, userId: teacher.id, preview: true, status: "PASSED" } });
    await api.put(`${url}/prerequisites`, { courseIds: [before.id] });
    const { coverUrl } = (await api.upload(`${url}/cover`, cover)).body;
    const image = (await api.upload("/assets", cover, { purpose: "inline", courseId: course.id })).body;
    await api.put(`/admin/lessons/${course.lessonIds[0]}`, { body: `<p>Mira</p><img src="${image.url}">` });
    const document = (await api.upload("/assets", pdf("Manual.pdf"), { lessonId: course.lessonIds[1]! })).body;
    const evidence = (await api.upload("/assets", pdf("Lista de asistencia.pdf"), { purpose: "document", courseId: course.id })).body;
    await prisma.trainingSession.create({ data: { title: "Práctica", startsAt: new Date(), evidenceAssetId: evidence.id } });

    const twins = await Promise.all([api.post(`${url}/duplicate`), api.post(`${url}/duplicate`)]);
    assert.deepEqual(twins.map((item) => [item.status, item.body.id]), [[201, twins[0].body.id], [201, twins[0].body.id]]);
    const copy: CourseEditor = twins[0].body;
    assert.deepEqual(
      [copy.title, copy.status, copy.version, copy.people, copy.audience, copy.approvedByName, copy.coverUrl],
      ["Extintores (copia)", "DRAFT", 1, 0, "SELECTED", null, coverUrl]
    );
    assert.deepEqual(shape(copy), [["Módulo 1", "Clase 1", "Clase 2"]]);
    assert.deepEqual(copy.prerequisites.map((item) => item.id), [before.id]);
    assert.deepEqual(copy.quizzes.map((item) => [item.title, item.status, item.questions, item.minutes, item.attempts]), [["Final", "PUBLISHED", 2, 1.5, 0]]);
    assert.equal(await prisma.asset.count({ where: { courseId: copy.id, title: "Lista de asistencia.pdf" } }), 0);
    const questions = (await api.get(`/admin/quizzes/${copy.quizzes[0]!.id}`)).body.questions;
    assert.deepEqual(questions.map((item: { prompt: string; problem: null }) => [item.prompt, item.problem]), [["Pregunta 1", null], ["Pregunta 3", null]]);
    assert.equal((await api.post(`${url}/duplicate`, { title: "Extintores en planta" })).body.title, "Extintores en planta");

    // El original se borra con sus archivos. La copia conserva portada, imagen, documento y examen.
    const keys = [await keyOf(document.id), await keyOf(image.id)] as const;
    await prisma.trainingSession.deleteMany({ where: { evidenceAssetId: evidence.id } });
    assert.deepEqual((await api.delete(url)).body, { ok: true });
    assert.equal(await onDisk(document.id, keys[0]), null);
    const [withImage, withDocument] = await Promise.all(
      lessonsOf(copy).map(async (lesson): Promise<LessonEditor> => (await api.get(`/admin/lessons/${lesson.id}`)).body)
    );
    const links = [coverUrl, /src="([^"]+)"/.exec(withImage!.body!)![1]!, withDocument!.documents[0]!.url].map((link) => link.replace(/^https?:\/\/[^/]+/, ""));
    assert.deepEqual(await Promise.all(links.map(async (link) => (await app.as(null).get(link)).status)), [200, 200, 200]);

    // Con gente adentro ya no se borra. Se ofrece archivarlo.
    await app.enroll(guard.id, copy.id);
    const used = await api.delete(`/admin/courses/${copy.id}`);
    assert.deepEqual(refused(used), [409, "IN_USE"]);
    assert.match(used.body.error, /Lo tiene 1 colaborador\. Archívalo/);
    await prisma.enrollment.deleteMany({ where: { courseId: copy.id } });
    const other = (await prisma.course.findFirstOrThrow({ where: { title: "Extintores en planta" } })).id;
    assert.deepEqual([(await api.delete(`/admin/courses/${copy.id}`)).status, (await api.delete(`/admin/courses/${other}`)).status], [200, 200]);
    assert.equal(await onDisk(image.id, keys[1]), null);
    assert.equal((await api.delete(url)).status, 404);
  });

  test("la portada nueva quita la anterior, y una que comparte la copia se queda", async () => {
    const teacher = await newTeacher("Laura Méndez");
    const course = await app.course({ ...draft, teacherId: teacher.id });
    const api = app.as(teacher);
    const change = async (courseId: string): Promise<string> => {
      const { status, body } = await api.upload(`/admin/courses/${courseId}/cover`, cover);
      assert.equal(status, 200, JSON.stringify(body));
      return /\/assets\/([^/]+)\/file/.exec(body.coverUrl)![1]!;
    };
    const first = await change(course.id);
    const key = await keyOf(first);
    const second = await change(course.id);
    assert.equal(await onDisk(first, key), null);
    const copy = (await api.post(`/admin/courses/${course.id}/duplicate`)).body.id;
    await change(copy);
    assert.equal(await prisma.asset.count({ where: { id: second } }), 1);
    const bad = await api.upload(`/admin/courses/${course.id}/cover`, pdf("portada.pdf"));
    assert.equal(bad.status, 415);
    assert.match((await editor(teacher, course.id)).coverUrl!, new RegExp(second));
    // Quitarla deja el curso sin portada y borra el archivo.
    const removed = await api.delete(`/admin/courses/${course.id}/cover`);
    assert.deepEqual([removed.status, removed.body.coverUrl], [200, null]);
    assert.equal(await prisma.asset.count({ where: { id: second } }), 0);
    assert.equal((await app.as(await newTeacher("Otra Persona")).delete(`/admin/courses/${course.id}/cover`)).status, 404);
  });

  test("los cursos previos no pueden dar la vuelta, y uno archivado deja de estorbar", async () => {
    const [teacher, guard] = [await newTeacher("Laura Méndez"), await app.user()];
    const api = app.as(teacher);
    const made = (title: string) => app.course({ title, teacherId: teacher.id });
    const [a, b, c, d, e] = [await made("A"), await made("B"), await made("C"), await made("D"), await made("E")];
    const require = (course: { id: string }, ...before: Array<{ id: string }>) =>
      api.put(`/admin/courses/${course.id}/prerequisites`, { courseIds: before.map((item) => item.id) });
    assert.deepEqual((await require(a, b, b)).body.prerequisites.map((item: { title: string }) => item.title), ["B"]);
    assert.equal((await require(b, c)).status, 200);
    // Directo, dando la vuelta completa y a sí mismo.
    assert.deepEqual(refused(await require(b, a)), [409, "CYCLE"]);
    const around = await require(c, a);
    assert.deepEqual([...refused(around), around.body.error], [409, "CYCLE", '"A" ya pide este curso antes, y nadie podría empezar ninguno de los dos.']);
    assert.deepEqual((await require(a, a)).body.fields, { courseIds: "Un curso no puede pedirse a sí mismo." });
    const secret = await app.course({ ...draft, title: "Ajeno" });
    assert.equal((await require(a, secret)).status, 400);
    // Los dos a la vez: el segundo ya ve lo que guardó el primero.
    const both = await Promise.all([require(d, e), require(e, d)]);
    assert.deepEqual(both.map((item) => item.status).sort(), [200, 409]);

    await app.enroll(guard.id, a.id);
    const locked = async () => (await app.as(guard).get(`/lessons/${a.lessonIds[0]}`)).status;
    const needed = async () => (await app.as(guard).get(`/courses/${a.id}`)).body.prerequisites.length;
    assert.deepEqual([await locked(), await needed()], [409, 1]);
    // Nadie lo podría acreditar ya, así que deja de pedirse.
    await api.post(`/admin/courses/${b.id}/archive`);
    assert.deepEqual([await locked(), await needed()], [200, 0]);
    // En el editor sigue en la lista, y guardarla con él no falla.
    assert.deepEqual((await require(a, b, d)).body.prerequisites.map((item: { title: string }) => item.title), ["B", "D"]);
  });
}
