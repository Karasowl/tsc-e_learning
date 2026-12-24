/**
 * Recibir archivos.
 *
 * Los que caben en una sola petición (fotos, firmas, documentos, evidencias):
 *
 *   return withUpload(request, { kinds: ["IMAGE"], maxMb: 10 }, async ({ file, fields }) => {
 *     const asset = await file.save({ private: true, uploadedById: auth.userId });
 *     ...
 *   });
 *
 * `file` ya se revisó por dentro. Si no se guarda, su copia temporal se borra sola. Para
 * hacerlo opcional se pasa `optional: true`, y entonces puede llegar null.
 *
 * Los videos y archivos pesados llegan en tramos chicos, para que una conexión mala no
 * obligue a empezar de nuevo: startUpload, addPart y finishUpload. Mientras tanto viven en
 * la carpeta `subiendo` y los que nadie terminó los borra cleanStaleUploads.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import type { Asset, Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyRequest } from "fastify";
import { HttpError, badRequest, conflict, notFound } from "./http.js";
import { KIND_HELP, detectFileType, isHeic, kindByName, type FileKind, type FileType } from "./file-types.js";
import type { Db } from "./notify.js";
import {
  appendFromStream,
  freeBytes,
  moveInStorage,
  openFile,
  removeFromStorage,
  storagePath,
  storedSize,
  writeFromStream
} from "./storage.js";

const STAGING = "subiendo";
const MB = 1024 * 1024;

/** Espacio que siempre se deja libre para la base y el sistema. */
const RESERVED_BYTES = 1024 * MB;

export type SaveOptions = {
  private: boolean;
  uploadedById: string;
  title?: string | undefined;
  courseId?: string | null | undefined;
  lessonId?: string | null | undefined;
};

export type ReceivedFile = FileType & {
  name: string;
  sizeBytes: number;
  /** Lo guarda en su lugar definitivo y crea su registro. */
  save(options: SaveOptions, client?: Db): Promise<Asset>;
};

type UploadRules = { kinds: FileKind[]; maxMb: number };

function helpText(kinds: FileKind[]): string {
  return `Sube ${kinds.map((kind) => KIND_HELP[kind]).join(", o ")}.`;
}

function wrongType(kinds: FileKind[], head?: Buffer): HttpError {
  const message =
    head && isHeic(head)
      ? "Esa foto está en el formato propio del iPhone y no se puede mostrar en todos los equipos. Mándala como JPG."
      : `Ese tipo de archivo no se puede usar aquí. ${helpText(kinds)}`;
  return new HttpError(415, message, { code: "FILE_TYPE" });
}

function tooLarge(maxMb: number): HttpError {
  return new HttpError(413, `El archivo pesa demasiado. El máximo es de ${maxMb} MB.`, { code: "TOO_LARGE" });
}

/** Nombre sin rutas ni caracteres raros, que es como se vuelve a descargar. */
export function cleanFileName(name: string): string {
  const base = path.basename(name.normalize("NFC").replaceAll("\\", "/"));
  const clean = base.replace(/[\u0000-\u001f<>:"/|?*]/g, " ").replace(/\s+/g, " ").trim();
  const extension = path.extname(clean).slice(0, 12);
  return `${(path.basename(clean, path.extname(clean)) || "archivo").slice(0, 120)}${extension}`;
}

async function createAsset(
  client: Db,
  file: { key: string; name: string; mimeType: string; sizeBytes: number; checksum: string | null },
  options: SaveOptions
): Promise<Asset> {
  const id = randomUUID();
  const storageKey = `archivos/${id.slice(0, 2)}/${id}${path.extname(file.name).toLowerCase()}`;
  await moveInStorage(file.key, storageKey);
  try {
    return await client.asset.create({
      data: {
        title: options.title?.trim() || file.name,
        mimeType: file.mimeType,
        storageKey,
        sizeBytes: BigInt(file.sizeBytes),
        checksum: file.checksum,
        private: options.private,
        uploadedById: options.uploadedById,
        courseId: options.courseId ?? null,
        lessonId: options.lessonId ?? null
      }
    });
  } catch (error) {
    await removeFromStorage(storageKey);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// En una sola petición
// ---------------------------------------------------------------------------

type Upload<Optional extends boolean> = {
  file: Optional extends true ? ReceivedFile | null : ReceivedFile;
  fields: Record<string, string>;
};

export async function withUpload<T, Optional extends boolean = false>(
  request: FastifyRequest,
  rules: UploadRules & { optional?: Optional },
  work: (upload: Upload<Optional>) => Promise<T>
): Promise<T> {
  if (!request.isMultipart()) {
    throw badRequest("Falta el archivo.");
  }
  const maxBytes = rules.maxMb * MB;
  if (Number(request.headers["content-length"] ?? 0) > maxBytes + MB) {
    throw tooLarge(rules.maxMb);
  }

  const fields: Record<string, string> = {};
  const staged: string[] = [];
  let file: ReceivedFile | null = null;
  let problem: HttpError | null = null;
  try {
    // Se lee hasta el final aunque algo no sirva. Si se cortara a la mitad, el navegador
    // reportaría una falla de red en vez de enseñar el motivo.
    for await (const part of request.parts({ limits: { fileSize: maxBytes } })) {
      if (part.type === "field") {
        fields[part.fieldname] = String(part.value ?? "");
        continue;
      }
      if (file || problem || !part.filename) {
        part.file.resume();
        continue;
      }
      const key = `${STAGING}/${randomUUID()}`;
      staged.push(key);
      const written = await writeFromStream(key, part.file);
      const type = detectFileType(written.head, part.filename);
      if (part.file.truncated) {
        problem = tooLarge(rules.maxMb);
      } else if (written.sizeBytes === 0) {
        problem = badRequest("El archivo está vacío.");
      } else if (!type || !rules.kinds.includes(type.kind)) {
        problem = wrongType(rules.kinds, written.head);
      } else {
        const name = cleanFileName(part.filename);
        file = {
          ...type,
          name,
          sizeBytes: written.sizeBytes,
          save: (options, client = getPrisma()) =>
            createAsset(client, { key, name, mimeType: type.mimeType, sizeBytes: written.sizeBytes, checksum: written.checksum }, options)
        };
      }
    }
    if (problem) {
      throw problem;
    }
    if (!file && !rules.optional) {
      throw badRequest("Falta el archivo.");
    }
    return await work({ file, fields } as Upload<Optional>);
  } finally {
    await Promise.all(staged.map((key) => removeFromStorage(key)));
  }
}

// ---------------------------------------------------------------------------
// Por tramos
// ---------------------------------------------------------------------------

/** Con una conexión de medio mega por segundo cada tramo tarda unos 30 segundos. */
export const PART_BYTES = 2 * MB;

/** Tope de cada tipo. Un video de clase de 10 minutos ronda los 300 MB. */
export const MAX_MB: Record<FileKind, number> = { VIDEO: 600, AUDIO: 100, DOCUMENT: 100, IMAGE: 15 };

type PartialUpload = { id: string; ownerId: string; name: string; sizeBytes: number; kind: FileKind; createdAt: string };

const partKey = (id: string) => `${STAGING}/${id}.part`;
const infoKey = (id: string) => `${STAGING}/${id}.json`;
const busy = new Set<string>();
/** Las que ya terminaron y en qué archivo quedaron. Alcanza con las más recientes. */
const finished = new Map<string, { ownerId: string; assetId: string }>();

export async function startUpload(input: { ownerId: string; name: string; sizeBytes: number }): Promise<{ id: string; partBytes: number }> {
  const name = cleanFileName(input.name);
  const kind = kindByName(name);
  if (!kind) {
    throw wrongType(["VIDEO", "DOCUMENT", "AUDIO", "IMAGE"]);
  }
  if (input.sizeBytes > MAX_MB[kind] * MB) {
    throw tooLarge(MAX_MB[kind]);
  }
  if ((await freeBytes()) < input.sizeBytes + RESERVED_BYTES) {
    throw conflict("El servidor se está quedando sin espacio. Avisa a quien administra la plataforma.", "NO_SPACE");
  }
  const id = randomUUID();
  const info: PartialUpload = { id, ownerId: input.ownerId, name, sizeBytes: input.sizeBytes, kind, createdAt: new Date().toISOString() };
  await mkdir(storagePath(STAGING), { recursive: true });
  await writeFile(storagePath(infoKey(id)), JSON.stringify(info));
  await writeFile(storagePath(partKey(id)), "");
  return { id, partBytes: PART_BYTES };
}

async function readUpload(id: string, ownerId: string): Promise<PartialUpload> {
  if (/^[0-9a-f-]{36}$/.test(id)) {
    const text = await readFile(storagePath(infoKey(id)), "utf8").catch(() => null);
    const info = text ? (JSON.parse(text) as PartialUpload) : null;
    if (info && info.ownerId === ownerId) {
      return info;
    }
  }
  throw notFound("Esa subida ya no existe. Vuelve a elegir el archivo.");
}

/** Cuánto ha llegado. Sirve para seguir donde se quedó. */
export async function uploadProgress(id: string, ownerId: string): Promise<{ received: number }> {
  await readUpload(id, ownerId);
  return { received: (await storedSize(partKey(id))) ?? 0 };
}

export async function addPart(
  id: string,
  ownerId: string,
  offset: number,
  body: Readable
): Promise<{ received: number }> {
  const info = await readUpload(id, ownerId);
  const received = (await storedSize(partKey(id))) ?? 0;
  if (busy.has(id) || offset !== received) {
    body.resume();
    throw conflict("El archivo se desacomodó en el camino. Se retoma donde se quedó.", "OFFSET");
  }
  busy.add(id);
  try {
    const next = await appendFromStream(partKey(id), offset, body, Math.min(PART_BYTES, info.sizeBytes - offset));
    if (offset === 0) {
      await assertUploadType(info);
    }
    return { received: next };
  } finally {
    busy.delete(id);
  }
}

/** Con el primer tramo ya se sabe qué es: si no sirve, se avisa sin esperar a que suba completo. */
async function assertUploadType(info: PartialUpload): Promise<FileType> {
  const chunks: Buffer[] = [];
  for await (const chunk of openFile(partKey(info.id), { start: 0, end: 4099 })) {
    chunks.push(chunk as Buffer);
  }
  const head = Buffer.concat(chunks);
  const type = detectFileType(head, info.name);
  if (!type || type.kind !== info.kind) {
    await cancelUpload(info.id, info.ownerId);
    throw wrongType([info.kind], head);
  }
  return type;
}

/** Si la respuesta se perdió en el camino, volver a pedirlo regresa el mismo archivo. */
export async function finishUpload(id: string, options: SaveOptions, client: Db = getPrisma()): Promise<Asset> {
  const before = finished.get(id);
  const saved = before?.ownerId === options.uploadedById && (await client.asset.findUnique({ where: { id: before.assetId } }));
  if (saved) {
    return saved;
  }
  const info = await readUpload(id, options.uploadedById);
  if ((await storedSize(partKey(id))) !== info.sizeBytes) {
    throw conflict("Faltan partes del archivo. Se retoma donde se quedó.", "OFFSET");
  }
  const type = await assertUploadType(info);
  const asset = await createAsset(
    client,
    { key: partKey(id), name: info.name, mimeType: type.mimeType, sizeBytes: info.sizeBytes, checksum: null },
    options
  );
  await removeFromStorage(infoKey(id));
  finished.set(id, { ownerId: options.uploadedById, assetId: asset.id });
  const [oldest] = finished.keys();
  if (oldest && finished.size > 200) {
    finished.delete(oldest);
  }
  return asset;
}

export async function cancelUpload(id: string, ownerId: string): Promise<void> {
  await readUpload(id, ownerId);
  await Promise.all([removeFromStorage(partKey(id)), removeFromStorage(infoKey(id))]);
}

/** Borra lo que se empezó a subir y nadie terminó en un día. */
export async function cleanStaleUploads(now = new Date()): Promise<number> {
  const names = await readdir(storagePath(STAGING)).catch(() => [] as string[]);
  let removed = 0;
  for (const name of names) {
    const key = `${STAGING}/${name}`;
    const info = await stat(storagePath(key)).catch(() => null);
    if (info && now.getTime() - info.mtimeMs > 86_400_000) {
      await removeFromStorage(key);
      removed += 1;
    }
  }
  return removed;
}

// ---------------------------------------------------------------------------
// Borrar
// ---------------------------------------------------------------------------

/** Dónde se usa un archivo. Mientras se use en algún lado no se puede borrar. */
const USES = {
  videoForLessons: true,
  thumbnailForCourses: true,
  photoOfUsers: true,
  signatureOfUsers: true,
  questionImages: true,
  signatories: true,
  sessionEvidence: true,
  externalCertificates: true
} satisfies Prisma.AssetCountOutputTypeSelect;

/**
 * Borra los archivos que ya nadie usa, con su copia en disco. Los que siguen en uso se
 * quedan: el video de otra clase, una imagen dentro de un texto o la firma impresa en una
 * constancia. Devuelve los que sí se borraron.
 */
export async function removeUnusedAssets(ids: Array<string | null | undefined>): Promise<string[]> {
  const prisma = getPrisma();
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) {
    return [];
  }
  const assets = await prisma.asset.findMany({
    where: { id: { in: wanted } },
    select: { id: true, lessonId: true, storageKey: true, _count: { select: USES } }
  });
  const removed: string[] = [];
  for (const asset of assets) {
    if (asset.lessonId || Object.values(asset._count).some((count) => count > 0)) {
      continue;
    }
    const mention = `%${asset.id}%`;
    const [used] = await prisma.$queryRaw<Array<{ used: boolean }>>`
      SELECT (
        EXISTS (SELECT 1 FROM "Lesson" WHERE body LIKE ${mention})
        OR EXISTS (SELECT 1 FROM "Course" WHERE description LIKE ${mention})
        OR EXISTS (SELECT 1 FROM "Certificate" WHERE snapshot::text LIKE ${mention})
        OR EXISTS (SELECT 1 FROM "CertificateTemplate" WHERE body::text LIKE ${mention} OR "signatureAssetId" = ${asset.id})
      ) AS used`;
    if (used?.used) {
      continue;
    }
    await prisma.asset.delete({ where: { id: asset.id } });
    await removeFromStorage(asset.storageKey).catch(() => undefined);
    removed.push(asset.id);
  }
  return removed;
}
