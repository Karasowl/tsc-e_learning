import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import type { CourseEditor, LessonEditor } from "../contract.js";
import { storedSize } from "../lib/storage.js";
import { VIDEO_HELP } from "../lib/video.js";
import { startApp, type ApiResponse, type TestUser } from "../test/harness.js";

const pdf = (name: string) => ({ name, type: "application/pdf", bytes: Buffer.from("%PDF-1.7\ncontenido de prueba") });

const app = await startApp();
if (app) {
  const { prisma } = app;
  const newTeacher = (name: string) => app.user({ roles: ["TEACHER"], name });
  const draft = { status: "DRAFT", publishedAt: null } as const;

  const editor = async (user: TestUser, courseId: string): Promise<CourseEditor> =>
    (await app.as(user).get(`/admin/courses/${courseId}`)).body;
  const shape = (course: CourseEditor) => course.modules.map((module) => [module.title, ...module.lessons.map((lesson) => lesson.title)]);
  const lessonsOf = (course: CourseEditor) => course.modules.flatMap((module) => module.lessons);
  const complete = (user: TestUser, lessonId: string | undefined) => app.as(user).post(`/lessons/${lessonId}/complete`);
  const refused = ({ status, body }: ApiResponse) => [status, body.code];
  /** Lo que ocupa en el disco, o null si ya no está. */
  const onDisk = async (assetId: string, storageKey: string) =>
    (await prisma.asset.count({ where: { id: assetId } })) === 0 ? await storedSize(storageKey) : "sigue anotado";
  const keyOf = async (assetId: string) => (await prisma.asset.findUniqueOrThrow({ where: { id: assetId } })).storageKey;

  const uploadVideo = async (user: TestUser, courseId: string): Promise<string> => {
    const bytes = Buffer.alloc(64, 1);
    bytes.write("ftypisom", 4, "latin1");
    const { body } = await app.as(user).post("/assets/uploads", { name: "Rondín.mp4", sizeBytes: bytes.byteLength });
    await app.server.inject({
      method: "PUT",
      url: `/assets/uploads/${body.id}?offset=0`,
      headers: { authorization: `Bearer ${user.token}`, "content-type": "application/octet-stream" },
      payload: bytes
    });
    return (await app.as(user).post(`/assets/uploads/${body.id}/finish`, { courseId })).body.id;
  };

  test("las secciones y las clases se acomodan, se mueven y se quitan sin que se pierda ninguna", async () => {
    const teacher = await newTeacher("Laura Méndez");
    const api = app.as(teacher);
    const { body: course } = (await api.post("/admin/courses", { title: "Accesos", kind: "COURSE" })) as ApiResponse<CourseEditor>;
    const url = `/admin/courses/${course.id}`;
    const [intro, middle, end] = course.modules.map((module) => module.id) as [string, string, string];
    const add = async (title: string, moduleId?: string): Promise<string> =>
      (await api.post(`${url}/lessons`, { title, ...(moduleId && { moduleId }) })).body.id;
    const [a, same] = await Promise.all([add("A", intro), add("A", intro)]);
    assert.equal(a, same);
    const [b, c, d] = [await add("B", intro), await add("C", middle), await add("D")];
    assert.deepEqual(shape(await editor(teacher, course.id)), [["Introducción", "A", "B"], ["Desarrollo", "C"], ["Antes del examen", "D"]]);
    const order = (...modules: Array<[string, ...string[]]>) =>
      api.put(`${url}/order`, { modules: modules.map(([id, ...lessonIds]) => ({ id, lessonIds })) });
    const positions = async () =>
      (await prisma.lesson.findMany({ where: { courseId: course.id }, orderBy: { position: "asc" } })).map((lesson) => `${lesson.position} ${lesson.title}`);

    const moved = await order([end, d, a], [intro], [middle, c, b]);
    const arranged = [["Antes del examen", "D", "A"], ["Introducción"], ["Desarrollo", "C", "B"]];
    assert.deepEqual(shape(moved.body), arranged);
    assert.deepEqual(await positions(), ["1 D", "2 A", "3 C", "4 B"]);
    // Alguien agregó o quitó algo mientras tanto: falta una, sobra una, se repite o falta una sección.
    const foreign = (await app.course()).lessonIds[0]!;
    for (const stale of [
      order([end, d, a], [intro], [middle, c]),
      order([end, d, a], [intro], [middle, c, b, foreign]),
      order([end, d, a], [intro, a], [middle, c]),
      order([end, d, a], [middle, c, b])
    ]) {
      assert.deepEqual(refused(await stale), [409, "OUTDATED"]);
    }
    // Dos personas acomodan a la vez: queda completo lo de una, nunca una mezcla.
    const both = await Promise.all([order([intro, a, b, c, d], [middle], [end]), order([middle, d, c], [end, b], [intro, a])]);
    assert.deepEqual(both.map((item) => item.status), [200, 200]);
    const winner = shape(await editor(teacher, course.id));
    assert.ok(
      [
        [["Introducción", "A", "B", "C", "D"], ["Desarrollo"], ["Antes del examen"]],
        [["Desarrollo", "D", "C"], ["Antes del examen", "B"], ["Introducción", "A"]]
      ].some((wanted) => JSON.stringify(wanted) === JSON.stringify(winner))
    );

    await order([end, d, a], [intro], [middle, c, b]);
    // Al cambiarla de sección queda al final de la nueva.
    await api.put(`/admin/lessons/${d}`, { moduleId: middle });
    assert.deepEqual(shape(await editor(teacher, course.id)), [["Antes del examen", "A"], ["Introducción"], ["Desarrollo", "C", "B", "D"]]);
    assert.equal((await api.put(`/admin/lessons/${d}`, { moduleId: "no-existe" })).status, 404);

    const twice = await Promise.all([api.post(`${url}/modules`, { title: "Cierre" }), api.post(`${url}/modules`, { title: "Cierre" })]);
    assert.deepEqual(twice.map((item) => item.status), [201, 201]);
    const closing = (await editor(teacher, course.id)).modules[3]!.id;
    assert.deepEqual(shape((await api.put(`/admin/modules/${closing}`, { title: "Repaso" })).body).at(-1), ["Repaso"]);
    // Las clases de la primera pasan a la siguiente, y las de las demás a la anterior.
    assert.deepEqual(shape((await api.delete(`/admin/modules/${end}`)).body), [["Introducción", "A"], ["Desarrollo", "C", "B", "D"], ["Repaso"]]);
    assert.deepEqual(shape((await api.delete(`/admin/modules/${middle}`)).body), [["Introducción", "A", "C", "B", "D"], ["Repaso"]]);
    assert.deepEqual(await positions(), ["1 A", "2 C", "3 B", "4 D"]);
    assert.deepEqual(shape((await api.delete(`/admin/modules/${closing}`)).body), [["Introducción", "A", "C", "B", "D"]]);
    assert.deepEqual(refused(await api.delete(`/admin/modules/${intro}`)), [409, "LAST_MODULE"]);
    assert.equal((await api.delete(`/admin/modules/${closing}`)).status, 404);
  });

  test("una clase se guarda limpia, con su video y sus documentos, y duplicarla no los comparte", async () => {
    const [teacher, stranger] = [await newTeacher("Laura Méndez"), await newTeacher("Otro instructor")];
    const course = await app.course({ ...draft, lessons: 3, teacherId: teacher.id });
    const [first, second, third] = course.lessonIds;
    const api = app.as(teacher);
    const url = `/admin/lessons/${second}`;
    const save = async (changes: object): Promise<LessonEditor> => (await api.put(url, changes)).body;

    const saved = await save({ body: '<p onclick="robar()">Hola</p><script>alert(1)</script><p style="color:red">Fin</p>', minutes: 1.5 });
    assert.deepEqual([saved.body, saved.title, saved.minutes], ["<p>Hola</p><p>Fin</p>", "Clase 2", 1.5]);
    assert.deepEqual([saved.position, saved.total, saved.previousId, saved.nextId], [2, 3, first, third]);
    // Solo se toca lo que viene.
    assert.deepEqual(await save({ title: "Rondín" }), { ...saved, title: "Rondín" });
    assert.equal((await api.put(url, { title: "  " })).body.fields.title, "Falta este dato.");
    assert.match((await api.put(url, { body: "a".repeat(400_001) })).body.fields.body, /pesa demasiado/);

    // En dos ventanas: la que se quedó atrás no encima el texto, salvo que lo pida. Repetir lo mismo no estorba.
    const newer = await save({ body: "<p>Hola a todos</p>", textMark: saved.textMark });
    assert.notEqual(newer.textMark, saved.textMark);
    assert.deepEqual(refused(await api.put(url, { body: "<p>Otra cosa</p>", textMark: saved.textMark })), [409, "OUTDATED"]);
    for (const harmless of [{ body: "<p>Hola a todos</p>", textMark: saved.textMark }, { title: "Rondín", textMark: saved.textMark }]) {
      assert.deepEqual(await save(harmless), newer);
    }
    assert.deepEqual(await save({ body: saved.body }), { ...saved, title: "Rondín" });

    const wrong = await api.put(url, { videoUrl: "https://ejemplo.com/pagina" });
    assert.deepEqual([wrong.status, wrong.body.fields], [400, { videoUrl: VIDEO_HELP }]);
    const linked = await save({ videoUrl: "youtu.be/abcdefghijk?t=90" });
    assert.deepEqual([linked.videoUrl, linked.video?.provider, linked.body], ["youtu.be/abcdefghijk?t=90", "YOUTUBE", saved.body]);
    // Lo importado a veces trae el código completo para incrustar: se enseña el enlace.
    const embed = { videoUrl: null, videoEmbed: '<iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe>' };
    await prisma.lesson.update({ where: { id: second! }, data: embed });
    assert.match((await api.get(url)).body.videoUrl, /^https:\/\/www\.youtube-nocookie\.com\/embed\/abcdefghijk/);
    // El video subido manda sobre el enlace, y solo lo puede usar quien lo subió.
    const [video, theirs] = [await uploadVideo(teacher, course.id), await uploadVideo(stranger, (await app.course({ teacherId: stranger.id })).id)];
    const stolen = await api.put(url, { videoAssetId: theirs });
    assert.deepEqual([stolen.status, Object.keys(stolen.body.fields)], [400, ["videoAssetId"]]);
    const uploaded = await save({ videoAssetId: video });
    assert.deepEqual([uploaded.videoUrl, uploaded.videoFile?.id, uploaded.video?.provider], [null, video, "FILE"]);

    const document = (await api.upload("/assets", pdf("Plano.pdf"), { lessonId: second! })).body;
    const copies = await Promise.all([api.post(`${url}/duplicate`), api.post(`${url}/duplicate`)]);
    assert.deepEqual(copies.map((item) => item.status), [201, 201]);
    const after = await editor(teacher, course.id);
    assert.deepEqual(shape(after), [["Módulo 1", "Clase 1", "Rondín", "Rondín (copia)", "Clase 3"]]);
    assert.deepEqual(lessonsOf(after).map((lesson) => [lesson.kind, lesson.documents]), [["TEXT", 0], ["MIXED", 1], ["MIXED", 1], ["TEXT", 0]]);

    // Cada una con lo suyo: borrar la original no le quita nada a la copia.
    const copyId = lessonsOf(after)[2]!.id;
    const keys = [await keyOf(document.id), await keyOf(video)] as const;
    assert.deepEqual(shape((await api.delete(url)).body), [["Módulo 1", "Clase 1", "Rondín (copia)", "Clase 3"]]);
    assert.equal(await onDisk(document.id, keys[0]), null);
    const copy: LessonEditor = (await api.get(`/admin/lessons/${copyId}`)).body;
    assert.deepEqual([copy.body, copy.documents.map((item) => item.title), copy.videoFile?.id, copy.position], [saved.body, ["Plano.pdf"], video, 2]);
    assert.equal((await app.as(null).get(copy.documents[0]!.url)).status, 200);
    // Cuando ya nadie usa el video, se va del disco.
    await api.put(`/admin/lessons/${copyId}`, { videoUrl: "https://vimeo.com/123456789" });
    assert.equal(await onDisk(video, keys[1]), null);
    assert.equal((await api.get(url)).status, 404);
  });

  test("si algo falla al duplicar una clase, ningún documento se pierde ni se queda suelto", async () => {
    const teacher = await newTeacher("Laura Méndez");
    const course = await app.course({ ...draft, teacherId: teacher.id });
    const api = app.as(teacher);
    for (const lessonId of course.lessonIds) {
      await api.upload("/assets", pdf("Plano.pdf"), { lessonId });
    }
    const [first, second] = course.lessonIds.map((id) => `/admin/lessons/${id}/duplicate`) as [string, string];
    const folder = path.join(app.config.localStorageRoot, "archivos");
    const onDiskNow = async () => (await readdir(folder, { recursive: true })).filter((name) => name.endsWith(".pdf")).length;
    const before = await onDiskNow();

    // La primera vez choca con otra operación y se repite sola. La tercera falla sin remedio.
    await prisma.$executeRaw`CREATE SEQUENCE veces`;
    await prisma.$executeRaw`
      CREATE FUNCTION tropieza() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE vez int := nextval('veces');
      BEGIN
        IF vez = 1 THEN RAISE EXCEPTION 'choque' USING ERRCODE = '40P01'; END IF;
        IF vez = 3 THEN RAISE EXCEPTION 'falla'; END IF;
        RETURN NEW;
      END $$`;
    await prisma.$executeRaw`CREATE TRIGGER tropieza BEFORE INSERT ON "Asset" FOR EACH ROW EXECUTE FUNCTION tropieza()`;
    assert.deepEqual([(await api.post(first)).status, await onDiskNow()], [201, before + 1]);
    assert.deepEqual([(await api.post(second)).status, await onDiskNow()], [500, before + 1]);
    await prisma.$executeRaw`DROP TRIGGER tropieza ON "Asset"`;

    // Ya guardada la copia, falla la bitácora: el documento ya es de la copia y se queda.
    await prisma.$executeRaw`ALTER TABLE "AuditEvent" RENAME TO "AuditEventAparte"`;
    const late = await api.post(second);
    await prisma.$executeRaw`ALTER TABLE "AuditEventAparte" RENAME TO "AuditEvent"`;
    assert.deepEqual([late.status, await onDiskNow()], [500, before + 2]);
    const copies = lessonsOf(await editor(teacher, course.id)).filter((lesson) => lesson.title.endsWith("(copia)"));
    assert.equal(copies.length, 2);
    for (const { id } of copies) {
      const [document] = (await api.get(`/admin/lessons/${id}`)).body.documents;
      assert.equal((await app.as(null).get(document.url)).status, 200);
    }
  });

  test("quitar una clase o la capacitación en sitio acredita a quien ya solo le faltaba eso", async () => {
    const teacher = await newTeacher("Laura Méndez");
    const api = app.as(teacher);
    const course = await app.course({ lessons: 3, teacherId: teacher.id });
    const [first, second, third] = course.lessonIds;
    const [ahead, behind] = [await app.user(), await app.user()];
    for (const [guard, seen] of [[ahead, [first, second]], [behind, [first]]] as const) {
      await app.enroll(guard.id, course.id);
      for (const lessonId of seen) {
        await complete(guard, lessonId);
      }
    }
    assert.equal((await api.delete(`/admin/lessons/${third}`)).status, 200);
    const states = async (courseId: string) => {
      const find = ({ id }: TestUser) => prisma.enrollment.findFirstOrThrow({ where: { userId: id, courseId } });
      return (await Promise.all([ahead, behind].map(find))).map((item) => [item.status, Number(item.progressPercent)]);
    };
    assert.deepEqual(await states(course.id), [["COMPLETED", 100], ["ACTIVE", 50]]);
    assert.equal(await prisma.certificate.count({ where: { userId: ahead.id } }), 1);
    // Una clase nueva no le quita su acreditación a nadie.
    const extra = (await api.post(`/admin/courses/${course.id}/lessons`, { title: "Nueva", body: "Texto" })).body.id;
    assert.deepEqual(await states(course.id), [["COMPLETED", 100], ["ACTIVE", 33.33]]);
    // Lo que cambia mientras está retirado cuenta al volver a publicarlo.
    await api.post(`/admin/courses/${course.id}/unpublish`);
    await Promise.all([api.delete(`/admin/lessons/${extra}`), api.delete(`/admin/lessons/${second}`)]);
    assert.deepEqual(await states(course.id), [["COMPLETED", 100], ["ACTIVE", 33.33]]);
    await api.post(`/admin/courses/${course.id}/publish`);
    assert.deepEqual(await states(course.id), [["COMPLETED", 100], ["COMPLETED", 100]]);

    const single = await app.course({ lessons: 1, teacherId: teacher.id, requiresSession: true });
    assert.deepEqual(refused(await api.delete(`/admin/lessons/${single.lessonIds[0]}`)), [409, "LAST_LESSON"]);
    await app.enroll(ahead.id, single.id);
    await app.enroll(behind.id, single.id);
    await complete(ahead, single.lessonIds[0]);
    assert.deepEqual((await states(single.id))[0], ["ACTIVE", 100]);
    await api.put(`/admin/courses/${single.id}`, { requiresSession: false });
    assert.deepEqual(await states(single.id), [["COMPLETED", 100], ["ACTIVE", 0]]);

    // En un curso para todos no caben en una sola transacción, y nadie se queda sin ponerse al día.
    const huge = await app.course({ teacherId: teacher.id });
    const crowd = Array.from({ length: 205 }, (_, index) => ({ id: `multitud-${index}`, displayName: `Persona ${index}` }));
    await prisma.user.createMany({ data: crowd });
    await prisma.enrollment.createMany({ data: crowd.map(({ id }) => ({ userId: id, courseId: huge.id, progressPercent: 50 })) });
    const seen = { lessonId: huge.lessonIds[0]!, completedAt: new Date() };
    await prisma.lessonProgress.createMany({ data: crowd.map(({ id }) => ({ userId: id, ...seen })) });
    await api.post(`/admin/courses/${huge.id}/lessons`, { title: "Nueva", body: "Texto" });
    assert.equal(await prisma.enrollment.count({ where: { courseId: huge.id, progressPercent: 33.33 } }), 205);
  });
}
