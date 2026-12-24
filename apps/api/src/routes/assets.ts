/** Archivos de los cursos: subir, cambiar de nombre, entregar y borrar. */
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import path from "node:path";
import type { Readable } from "node:stream";
import { z } from "zod";
import type { UploadedFile, UploadSession } from "../contract.js";
import { assetSignatureValid } from "../lib/asset-urls.js";
import { authorize, isAdmin, type AuthContext } from "../lib/auth.js";
import { opensInBrowser } from "../lib/file-types.js";
import { badRequest, conflict, forbidden, gone, idParams, notFound, parse } from "../lib/http.js";
import { assertCanEditCourse } from "../lib/scope.js";
import { openFile, storedSize } from "../lib/storage.js";
import {
  addPart,
  cancelUpload,
  finishUpload,
  removeUnusedAssets,
  startUpload,
  uploadProgress,
  withUpload
} from "../lib/uploads.js";
import { fileLink, fileSelect } from "../lib/views.js";

const purposeSchema = z.enum(["cover", "inline", "question", "document"]);
const uploadStart = z.object({ name: z.string().trim().min(1).max(255), sizeBytes: z.number().int().positive() });
const renameInput = z.object({ title: z.string().trim().min(1, "Escribe el nombre del documento.").max(160) });
const attachTo = z.object({ courseId: z.string().max(60).nullish(), lessonId: z.string().max(60).nullish() });

/**
 * Porción pedida con Range ("bytes=0-1023", "bytes=500-", "bytes=-500"). Null si no viene,
 * si pide varias o si no se entiende: entonces se manda completo.
 */
export function parseRangeHeader(header: string | undefined, size: number): { start: number; end: number } | "INVALID" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (!match || (!match[1] && !match[2])) {
    return null;
  }
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start >= size || end < start ? "INVALID" : { start, end };
}

/** Curso al que va el archivo. Comprueba que quien lo sube pueda editarlo. */
async function resolveTarget(auth: AuthContext, input: { courseId?: string | null | undefined; lessonId?: string | null | undefined }) {
  let courseId = input.courseId || null;
  const lessonId = input.lessonId || null;
  if (lessonId) {
    const lesson = await getPrisma().lesson.findUnique({ where: { id: lessonId }, select: { courseId: true } });
    if (!lesson) {
      throw notFound("Esa clase ya no existe.");
    }
    courseId = lesson.courseId;
  }
  if (courseId) {
    await assertCanEditCourse(auth, courseId);
  }
  return { courseId, lessonId };
}

export async function registerAssetRoutes(server: FastifyInstance) {
  server.post("/assets", async (request, reply): Promise<UploadedFile> => {
    const auth = await authorize(request, "COURSES_CREATE");
    return withUpload(request, { kinds: ["IMAGE", "DOCUMENT", "AUDIO"], maxMb: 25 }, async ({ file, fields }) => {
      const purpose = parse(purposeSchema, fields.purpose ?? (fields.lessonId ? "document" : undefined));
      const target = await resolveTarget(auth, fields);
      if (purpose !== "document" && file.kind !== "IMAGE") {
        throw badRequest("Aquí va una imagen JPG, PNG, WebP o GIF.");
      }
      const asset = await file.save({
        private: purpose === "document",
        uploadedById: auth.userId,
        courseId: target.courseId,
        lessonId: purpose === "document" ? target.lessonId : null
      });
      reply.code(201);
      return fileLink(asset);
    });
  });

  // -------------------------------------------------------------------------
  // Por tramos
  // -------------------------------------------------------------------------

  server.post("/assets/uploads", async (request, reply): Promise<UploadSession> => {
    const auth = await authorize(request, "COURSES_CREATE");
    const input = parse(uploadStart, request.body);
    reply.code(201);
    return startUpload({ ownerId: auth.userId, ...input });
  });

  server.get("/assets/uploads/:id", async (request) => {
    const auth = await authorize(request, "COURSES_CREATE");
    return uploadProgress(parse(idParams, request.params).id, auth.userId);
  });

  server.put("/assets/uploads/:id", async (request) => {
    const auth = await authorize(request, "COURSES_CREATE");
    const { offset } = parse(z.object({ offset: z.coerce.number().int().min(0) }), request.query);
    if (!isStream(request.body)) {
      throw badRequest("Falta el tramo del archivo.");
    }
    return addPart(parse(idParams, request.params).id, auth.userId, offset, request.body);
  });

  server.post("/assets/uploads/:id/finish", async (request, reply): Promise<UploadedFile> => {
    const auth = await authorize(request, "COURSES_CREATE");
    const target = await resolveTarget(auth, parse(attachTo, request.body ?? {}));
    const asset = await finishUpload(parse(idParams, request.params).id, { private: true, uploadedById: auth.userId, ...target });
    reply.code(201);
    return fileLink(asset);
  });

  server.delete("/assets/uploads/:id", async (request) => {
    const auth = await authorize(request, "COURSES_CREATE");
    await cancelUpload(parse(idParams, request.params).id, auth.userId);
    return { ok: true };
  });

  // -------------------------------------------------------------------------
  // Cambiar de nombre, borrar y entregar
  // -------------------------------------------------------------------------

  server.put("/assets/:id", async (request): Promise<UploadedFile> => {
    const auth = await authorize(request, "COURSES_CREATE");
    const { id } = parse(idParams, request.params);
    const { title } = parse(renameInput, request.body);
    // Las fotos, las firmas y las evidencias conservan el nombre con el que llegaron.
    if (!(await editableAsset(auth, id)).lessonId) {
      throw badRequest("Solo se le cambia el nombre a un documento de una clase.");
    }
    return fileLink(await getPrisma().asset.update({ where: { id }, data: { title }, select: fileSelect }));
  });

  server.delete("/assets/:id", async (request) => {
    const auth = await authorize(request, "COURSES_CREATE");
    const { id } = parse(idParams, request.params);
    const asset = await editableAsset(auth, id);
    if (asset.lessonId) {
      await getPrisma().asset.update({ where: { id }, data: { lessonId: null } });
    }
    const removed = await removeUnusedAssets([id]);
    // Un documento ya salió de su clase. Si otra lo usa, el archivo se queda para esa.
    if (removed.length === 0 && !asset.lessonId) {
      throw conflict("Ese archivo se está usando en otra parte del curso. Quítalo de ahí primero.", "IN_USE");
    }
    return { ok: true };
  });

  server.get("/assets/:id/file", { compress: false }, async (request, reply) => sendAsset(request, reply));
}

/** El archivo, si quien pide lo puede cambiar: el de un curso, quien edita el curso. */
async function editableAsset(auth: AuthContext, id: string) {
  const asset = await getPrisma().asset.findUnique({
    where: { id },
    select: { courseId: true, lessonId: true, uploadedById: true, lesson: { select: { courseId: true } } }
  });
  if (!asset) {
    throw notFound("Ese archivo ya no existe.");
  }
  const courseId = asset.courseId ?? asset.lesson?.courseId ?? null;
  if (courseId) {
    await assertCanEditCourse(auth, courseId);
  } else if (asset.uploadedById !== auth.userId && !isAdmin(auth)) {
    throw forbidden("Solo puede cambiarlo quien lo subió.");
  }
  return asset;
}

function isStream(body: unknown): body is Readable {
  return typeof (body as Readable | null)?.pipe === "function";
}

/** Los documentos importados se llaman "Manual del guardia", sin terminación, y así no abren. */
function encodeFileName(title: string, storageKey: string): string {
  const name = /\.\w{2,5}$/.test(title) ? title : `${title}${path.extname(storageKey)}`;
  return encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
}

async function sendAsset(request: FastifyRequest, reply: FastifyReply) {
  const { id } = parse(idParams, request.params);
  const query = request.query as Record<string, string | undefined>;
  const asset = await getPrisma().asset.findUnique({
    where: { id },
    select: { id: true, title: true, mimeType: true, storageKey: true, private: true }
  });
  if (!asset) {
    throw notFound("Ese archivo ya no existe.");
  }
  if (asset.private && !assetSignatureValid(asset.id, query.e, query.s)) {
    throw gone("Este enlace ya venció. Vuelve a abrir el archivo desde la plataforma.", "LINK_EXPIRED");
  }

  // Un archivo nunca cambia de contenido: si se reemplaza, es otro con otra dirección.
  const etag = `"${asset.id}"`;
  const mimeType = asset.mimeType ?? "application/octet-stream";
  const inline = query.d !== "1" && opensInBrowser(mimeType);
  reply
    .header("etag", etag)
    .header("cache-control", asset.private ? "private, max-age=21600" : "public, max-age=31536000, immutable")
    .header("accept-ranges", "bytes")
    .header("cross-origin-resource-policy", "cross-origin")
    .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; media-src 'self'; img-src 'self'; frame-ancestors *")
    .header(
      "content-disposition",
      `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeFileName(asset.title, asset.storageKey)}`
    );
  if (request.headers["if-none-match"] === etag) {
    return reply.code(304).send();
  }

  const size = await storedSize(asset.storageKey);
  if (size === null) {
    request.log.warn({ assetId: asset.id }, "Falta en disco un archivo registrado");
    throw notFound("No encontramos ese archivo en el servidor. Avisa a quien administra el curso.");
  }
  reply.type(inline || opensInBrowser(mimeType) ? mimeType : "application/octet-stream");

  const range = parseRangeHeader(request.headers.range, size);
  if (range === "INVALID") {
    return reply.code(416).header("content-range", `bytes */${size}`).send();
  }
  if (range) {
    reply.code(206).header("content-range", `bytes ${range.start}-${range.end}/${size}`).header("content-length", range.end - range.start + 1);
    return reply.send(request.method === "HEAD" ? undefined : openFile(asset.storageKey, range));
  }
  reply.header("content-length", size);
  return reply.send(request.method === "HEAD" || size === 0 ? "" : openFile(asset.storageKey));
}
