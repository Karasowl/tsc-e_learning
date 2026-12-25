import assert from "node:assert/strict";
import disk, { readdir } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { assetSignatureValid, assetUrl } from "../lib/asset-urls.js";
import { startApp, type TestUser } from "../test/harness.js";
import { png } from "../test/images.js";
import { parseRangeHeader } from "./assets.js";

const PNG = png(400, 300).bytes;
const PDF = Buffer.from("%PDF-1.7\ncontenido de prueba");
const MP4 = (size: number) => {
  const bytes = Buffer.alloc(size, 1);
  bytes.write("ftypisom", 4, "latin1");
  return bytes;
};

test("entiende la porción de video que pide el teléfono", () => {
  assert.deepEqual(parseRangeHeader("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRangeHeader("bytes=900-", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRangeHeader("bytes=-100", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRangeHeader("bytes=990-5000", 1000), { start: 990, end: 999 });
  assert.equal(parseRangeHeader("bytes=1000-", 1000), "INVALID");
  assert.equal(parseRangeHeader("bytes=0-1,5-9", 1000), null);
  assert.equal(parseRangeHeader(undefined, 1000), null);
});

const app = await startApp();
if (app) {
  const teacher = await app.user({ roles: ["TEACHER"] });
  const other = await app.user({ roles: ["TEACHER"] });
  const guard = await app.user();
  const course = await app.course({ teacherId: teacher.id });
  const staging = async () => (await readdir(path.join(app.config.localStorageRoot, "subiendo")).catch(() => [])).length;

  test("una portada se sube, se ve sin sesión y se queda guardada en el teléfono", async () => {
    const uploaded = await app
      .as(teacher)
      .upload("/assets", { name: "portada.png", type: "image/png", bytes: PNG }, { purpose: "cover", courseId: course.id });
    assert.equal(uploaded.status, 201);
    assert.equal(uploaded.body.mimeType, "image/png");
    const file = await app.as(null).get(uploaded.body.url);
    assert.equal(file.status, 200);
    assert.deepEqual(file.raw, PNG);
    assert.match(String(file.headers["cache-control"]), /immutable/);
    assert.equal(file.headers["x-content-type-options"], "nosniff");
    assert.equal(await staging(), 0);
  });

  test("rechaza lo que no es lo que dice ser, diciendo por qué", async () => {
    const fake = await app
      .as(teacher)
      .upload("/assets", { name: "foto.png", type: "image/png", bytes: Buffer.from("<html><script>alert(1)</script>") }, { purpose: "inline" });
    assert.equal(fake.status, 415);
    assert.match(fake.body.error, /Sube una imagen JPG/);
    const heic = Buffer.alloc(64);
    heic.write("ftypheic", 4, "latin1");
    const iphone = await app.as(teacher).upload("/assets", { name: "foto.heic", type: "image/heic", bytes: heic }, { purpose: "inline" });
    assert.match(iphone.body.error, /iPhone/);
    const pdfAsCover = await app.as(teacher).upload("/assets", { name: "a.pdf", type: "application/pdf", bytes: PDF }, { purpose: "cover" });
    assert.equal(pdfAsCover.status, 400);
    assert.equal(await staging(), 0);
  });

  test("solo arma cursos el personal, y cada quien los suyos", async () => {
    const file = { name: "a.png", type: "image/png", bytes: PNG };
    assert.equal((await app.as(guard).upload("/assets", file, { purpose: "cover" })).status, 403);
    assert.equal((await app.as(other).upload("/assets", file, { purpose: "cover", courseId: course.id })).status, 403);
  });

  test("un documento de clase solo se abre con su enlace firmado", async () => {
    const lessonId = course.lessonIds[0]!;
    const uploaded = await app
      .as(teacher)
      .upload("/assets", { name: "Manual de acceso.pdf", type: "application/pdf", bytes: PDF }, { lessonId });
    assert.equal(uploaded.status, 201);
    const stored = await app.prisma.asset.findUniqueOrThrow({ where: { id: uploaded.body.id } });
    assert.equal(stored.lessonId, lessonId);
    assert.equal(stored.courseId, course.id);
    assert.equal(stored.private, true);

    const signed = await app.as(null).get(uploaded.body.url);
    assert.equal(signed.status, 200);
    assert.match(String(signed.headers["content-disposition"]), /^inline; filename\*=UTF-8''Manual%20de%20acceso\.pdf$/);
    const bare = await app.as(null).get(`/assets/${uploaded.body.id}/file`);
    assert.equal(bare.status, 410);
    assert.equal(bare.body.code, "LINK_EXPIRED");
  });

  test("el enlace de un archivo privado sirve para un turno y deja de servir ese mismo día", () => {
    const HOUR = 3_600_000;
    for (const start of ["2026-05-04T00:00:01Z", "2026-05-04T11:59:59Z", "2026-05-04T17:30:00Z"]) {
      const now = new Date(start);
      const link = new URL(assetUrl({ id: "evidencia", private: true }, { now }), "https://api.tsc.local").searchParams;
      const opens = (hours: number) => assetSignatureValid("evidencia", link.get("e"), link.get("s"), new Date(now.getTime() + hours * HOUR));
      assert.deepEqual([opens(0), opens(6), opens(12.1)], [true, true, false], start);
    }
  });

  test("lo que se sube nunca se queda con el espacio de la base", async (t) => {
    const MB = 1024 * 1024;
    let free = 0;
    t.mock.method(disk, "statfs", async () => ({ bavail: free, bsize: MB }));
    syncBuiltinESMExports();
    const start = (user: TestUser, name: string) => app.as(user).post("/assets/uploads", { name, sizeBytes: 500 * MB });
    try {
      // Caben dos videos de 500 MB y siempre se deja 1 GB libre. El tercero no cabe aunque los otros vayan empezando.
      free = 2100;
      const [first, second] = [await start(teacher, "uno.mp4"), await start(other, "dos.mp4")];
      assert.deepEqual([first.status, second.status], [201, 201]);
      const full = await start(teacher, "tres.mp4");
      assert.deepEqual([full.status, full.body.code], [409, "NO_SPACE"]);
      await app.as(teacher).delete(`/assets/uploads/${first.body.id}`);
      const third = await start(teacher, "tres.mp4");
      assert.equal(third.status, 201);
      await app.as(other).delete(`/assets/uploads/${second.body.id}`);
      await app.as(teacher).delete(`/assets/uploads/${third.body.id}`);

      // Las fotos tampoco pasan si ya no queda, y la respuesta dice por qué.
      free = 1024;
      const photo = await app.as(guard).upload("/me/photo", png(800, 800));
      assert.deepEqual([photo.status, photo.body.code], [409, "NO_SPACE"]);
    } finally {
      t.mock.reset();
      syncBuiltinESMExports();
    }
  });

  test("de lo que alguien deja a medias solo se guardan las últimas ocho", async () => {
    const owner = await app.user({ roles: ["TEACHER"] });
    const ids: string[] = [];
    for (let number = 1; number <= 10; number += 1) {
      ids.push((await app.as(owner).post("/assets/uploads", { name: `video ${number}.mp4`, sizeBytes: 1000 })).body.id);
    }
    const found = await Promise.all(ids.map(async (id) => (await app.as(owner).get(`/assets/uploads/${id}`)).status));
    assert.deepEqual(found, [404, 404, ...Array(8).fill(200)]);
    await Promise.all(ids.slice(2).map((id) => app.as(owner).delete(`/assets/uploads/${id}`)));
  });

  test("un video sube por tramos, retoma donde iba y se entrega por porciones", async () => {
    const bytes = MP4(5 * 1024 * 1024);
    const started = await app.as(teacher).post("/assets/uploads", { name: "Rondín nocturno.mp4", sizeBytes: bytes.byteLength });
    assert.equal(started.status, 201);
    const { id, partBytes } = started.body;
    const send = (offset: number) =>
      app.server.inject({
        method: "PUT",
        url: `/assets/uploads/${id}?offset=${offset}`,
        headers: { authorization: `Bearer ${teacher.token}`, "content-type": "application/octet-stream" },
        payload: bytes.subarray(offset, offset + partBytes)
      });

    assert.equal((await send(0)).json().received, partBytes);
    // Un tramo repetido o adelantado no descompone lo que ya llegó.
    assert.equal((await send(0)).json().code, "OFFSET");
    const early = await app.as(teacher).post(`/assets/uploads/${id}/finish`, { lessonId: course.lessonIds[1] });
    assert.equal(early.status, 409);
    const where = await app.as(teacher).get(`/assets/uploads/${id}`);
    assert.equal(where.body.received, partBytes);
    assert.equal((await app.as(other).get(`/assets/uploads/${id}`)).status, 404);

    for (let offset = partBytes; offset < bytes.byteLength; offset += partBytes) {
      assert.equal((await send(offset)).statusCode, 200);
    }
    const finished = await app.as(teacher).post(`/assets/uploads/${id}/finish`, { courseId: course.id });
    assert.equal(finished.status, 201);
    assert.equal(finished.body.mimeType, "video/mp4");
    assert.equal(finished.body.sizeBytes, bytes.byteLength);
    assert.equal(await staging(), 0);
    // La respuesta se pudo perder en el camino: pedirlo otra vez regresa el mismo, y solo a quien lo subió.
    const again = await app.as(teacher).post(`/assets/uploads/${id}/finish`, { courseId: course.id });
    assert.deepEqual([again.status, again.body.id], [201, finished.body.id]);
    assert.equal((await app.as(other).post(`/assets/uploads/${id}/finish`, {})).status, 404);

    const slice = await app.server.inject({ method: "GET", url: finished.body.url, headers: { range: "bytes=4-11" } });
    assert.equal(slice.statusCode, 206);
    assert.equal(slice.rawPayload.toString("latin1"), "ftypisom");
    assert.equal(slice.headers["content-range"], `bytes 4-11/${bytes.byteLength}`);
    const beyond = await app.server.inject({ method: "GET", url: finished.body.url, headers: { range: "bytes=99999999-" } });
    assert.equal(beyond.statusCode, 416);
  });

  test("un video que no lo es se rechaza desde el primer tramo", async () => {
    const started = await app.as(teacher).post("/assets/uploads", { name: "clase.mp4", sizeBytes: 100 });
    const response = await app.server.inject({
      method: "PUT",
      url: `/assets/uploads/${started.body.id}?offset=0`,
      headers: { authorization: `Bearer ${teacher.token}`, "content-type": "application/octet-stream" },
      payload: Buffer.alloc(100, 65)
    });
    assert.equal(response.statusCode, 415);
    assert.equal(await staging(), 0);
    assert.equal((await app.as(teacher).post("/assets/uploads", { name: "virus.exe", sizeBytes: 100 })).status, 415);
    const huge = await app.as(teacher).post("/assets/uploads", { name: "clase.mp4", sizeBytes: 3_000_000_000 });
    assert.equal(huge.status, 413);
    assert.match(huge.body.error, /máximo es de 600 MB/);
  });

  test("quitar un documento de una clase no rompe la otra que lo usa", async () => {
    const [first, second] = course.lessonIds as [string, string];
    const document = (await app.as(teacher).upload("/assets", { name: "Croquis.pdf", type: "application/pdf", bytes: PDF }, { lessonId: first })).body;
    await app.prisma.lesson.update({ where: { id: second }, data: { body: `<a href="/assets/${document.id}/file">Croquis</a>` } });
    const renamed = await app.as(teacher).put(`/assets/${document.id}`, { title: "Croquis de la planta" });
    assert.deepEqual([renamed.status, renamed.body.title], [200, "Croquis de la planta"]);
    assert.equal((await app.as(teacher).put(`/assets/${document.id}`, { title: " " })).status, 400);
    assert.ok((await app.as(other).put(`/assets/${document.id}`, { title: "Ajeno" })).status >= 403);
    assert.deepEqual((await app.as(teacher).delete(`/assets/${document.id}`)).body, { ok: true });
    assert.equal((await app.prisma.asset.findUniqueOrThrow({ where: { id: document.id } })).lessonId, null);
    assert.equal((await app.as(null).get(document.url)).status, 200);
    await app.prisma.lesson.update({ where: { id: second }, data: { body: "" } });
    assert.equal((await app.as(teacher).delete(`/assets/${document.id}`)).status, 200);
    assert.equal(await app.prisma.asset.count({ where: { id: document.id } }), 0);
  });

  test("no se borra un archivo que todavía se usa", async () => {
    const image = (await app.as(teacher).upload("/assets", { name: "x.png", type: "image/png", bytes: PNG }, { purpose: "inline" })).body;
    await app.prisma.lesson.update({
      where: { id: course.lessonIds[0]! },
      data: { body: `<p><img src="/assets/${image.id}/file"></p>` }
    });
    assert.equal((await app.as(teacher).delete(`/assets/${image.id}`)).body.code, "IN_USE");
    await app.prisma.lesson.update({ where: { id: course.lessonIds[0]! }, data: { body: "" } });
    assert.equal((await app.as(other).delete(`/assets/${image.id}`)).status, 403);
    assert.equal((await app.as(teacher).delete(`/assets/${image.id}`)).status, 200);
    assert.equal((await app.as(null).get(image.url)).status, 404);
  });
}
