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
import { imageProblem } from "./image-bytes.js";
import type { Db } from "./notify.js";
import { oneByOne } from "./one-by-one.js";
import {
  appendFromStream,
  freeBytes,
  moveInStorage,
  openFile,
  readFromStorage,
  removeFromStorage,
  storagePath,
  storedSize,
  writeFromStream
} from "./storage.js";
import { cutText } from "./text.js";

const STAGING = "subiendo";
const MB = 1024 * 1024;

/** Espacio que siempre se deja libre: en el mismo disco viven la base y el sistema. */
const RESERVED_BYTES = 1024 * MB;

async function spaceProblem(bytes: number): Promise<HttpError | null> {
  return (await freeBytes()) < bytes + RESERVED_BYTES
    ? conflict("El servidor se está quedando sin espacio. Avisa a quien administra la plataforma.", "NO_SPACE")
    : null;
}

/** De una en una: 25 MB caben en memoria, y los de cien fotos a la vez no. */
const readInTurn = oneByOne();

async function pictureProblem(key: string): Promise<HttpError | null> {
  const problem = await readInTurn(async () => imageProblem(await readFromStorage(key)));
  return problem === null ? null : badRequest(problem, { file: problem });
}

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
  checksum: string;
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
  return `${cutText(path.basename(clean, path.extname(clean)) || "archivo", 120)}${extension}`;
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

/** Lo que anunciaron las peticiones que todavía están llegando. */
let arriving = 0;

export async function withUpload<T, Optional extends boolean = false>(
  request: FastifyRequest,
  rules: UploadRules & { optional?: Optional },
  work: (upload: Upload<Optional>) => Promise<T>
): Promise<T> {
  if (!request.isMultipart()) {
    throw badRequest("Falta el archivo.");
  }
  const maxBytes = rules.maxMb * MB;
  const announced = Number(request.headers["content-length"]) || maxBytes;
  if (announced > maxBytes + MB) {
    throw tooLarge(rules.maxMb);
  }

  const fields: Record<string, string> = {};
  const staged: string[] = [];
  let file: ReceivedFile | null = null;
  let problem: HttpError | null = null;
  arriving += announced;
  try {
    problem = await spaceProblem(arriving);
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
      } else if (type.kind === "IMAGE") {
        problem = await pictureProblem(key);
      }
      if (type && !problem) {
        const name = cleanFileName(part.filename);
        file = {
          ...type,
          name,
          sizeBytes: written.sizeBytes,
          checksum: written.checksum,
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
    arriving -= announced;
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

/** Las que puede tener abiertas una persona. Con la que sigue se borra la más vieja, que casi siempre es una que dejó a medias. */
const MAX_OPEN = 8;

type PartialUpload = { id: string; ownerId: string; name: string; sizeBytes: number; kind: FileKind; createdAt: string };

const partKey = (id: string) => `${STAGING}/${id}.part`;
const infoKey = (id: string) => `${STAGING}/${id}.json`;
const busy = new Set<string>();
/** Las que ya terminaron y en qué archivo quedaron. Alcanza con las más recientes. */
const finished = new Map<string, { ownerId: string; assetId: string }>();

/** Las que se están recibiendo, de todas las personas, de la más vieja a la más nueva. */
async function openUploads(): Promise<PartialUpload[]> {
  const names = await readdir(storagePath(STAGING)).catch(() => [] as string[]);
  const infos = await Promise.all(names.filter((name) => name.endsWith(".json")).map((name) => uploadInfo(path.parse(name).name)));
  return infos.filter((info) => info !== null).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Lo que falta por llegar de las que ya empezaron también va a ocupar lugar. */
async function missingBytes(uploads: PartialUpload[]): Promise<number> {
  const sizes = await Promise.all(uploads.map(async ({ id, sizeBytes }) => sizeBytes - ((await storedSize(partKey(id))) ?? 0)));
  return sizes.reduce((total, size) => total + size, 0);
}

/** Dos que empiezan juntas no pueden contar las dos con el mismo espacio. */
const startInTurn = oneByOne();

export async function startUpload(input: { ownerId: string; name: string; sizeBytes: number }): Promise<{ id: string; partBytes: number }> {
  const name = cleanFileName(input.name);
  const kind = kindByName(name);
  if (!kind) {
    throw wrongType(["VIDEO", "DOCUMENT", "AUDIO", "IMAGE"]);
  }
  if (input.sizeBytes > MAX_MB[kind] * MB) {
    throw tooLarge(MAX_MB[kind]);
  }
  return startInTurn(async () => {
    const open = await openUploads();
    const mine = open.filter((upload) => upload.ownerId === input.ownerId);
    const abandoned = mine.slice(0, Math.max(0, mine.length - MAX_OPEN + 1));
    await Promise.all(abandoned.map(removeUpload));
    const problem = await spaceProblem(input.sizeBytes + (await missingBytes(open.filter((upload) => !abandoned.includes(upload)))));
    if (problem) {
      throw problem;
    }
    const id = randomUUID();
    const info: PartialUpload = { id, ownerId: input.ownerId, name, sizeBytes: input.sizeBytes, kind, createdAt: new Date().toISOString() };
    await mkdir(storagePath(STAGING), { recursive: true });
    await writeFile(storagePath(infoKey(id)), JSON.stringify(info));
    await writeFile(storagePath(partKey(id)), "");
    return { id, partBytes: PART_BYTES };
  });
}

/** Null si no existe, o si se cortó la luz mientras se anotaba. */
async function uploadInfo(id: string): Promise<PartialUpload | null> {
  try {
    return JSON.parse(await readFile(storagePath(infoKey(id)), "utf8")) as PartialUpload;
  } catch {
    return null;
  }
}

async function readUpload(id: string, ownerId: string): Promise<PartialUpload> {
  const info = /^[0-9a-f-]{36}$/.test(id) ? await uploadInfo(id) : null;
  if (info?.ownerId !== ownerId) {
    throw notFound("Esa subida ya no existe. Vuelve a elegir el archivo.");
  }
  return info;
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
  const problem = type.kind === "IMAGE" ? await pictureProblem(partKey(id)) : null;
  if (problem) {
    await removeUpload(info);
    throw problem;
  }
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

async function removeUpload({ id }: { id: string }): Promise<void> {
  await Promise.all([removeFromStorage(partKey(id)), removeFromStorage(infoKey(id))]);
}

export async function cancelUpload(id: string, ownerId: string): Promise<void> {
  await removeUpload(await readUpload(id, ownerId));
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
