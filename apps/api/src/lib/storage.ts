/**
 * Archivos en el disco del servidor. Entran y salen por tramos: un video de 500 MB nunca
 * se carga completo en memoria.
 */
import { createHash, type Hash } from "node:crypto";
import { createReadStream, createWriteStream, type ReadStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, statfs } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { getConfig } from "./config.js";

/** Lugar en el disco. Rechaza claves que se salgan de la carpeta de archivos. */
export function storagePath(key: string): string {
  const root = path.resolve(getConfig().localStorageRoot);
  const full = path.resolve(root, key.replaceAll("\\", "/").replace(/^\/+/, ""));
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new Error("La clave del archivo se sale de la carpeta de archivos");
  }
  return full;
}

export type Written = { sizeBytes: number; checksum: string; head: Buffer };

/** Primeros bytes que se guardan para saber qué archivo es en realidad. */
const HEAD_BYTES = 4100;

/** Guarda lo que va llegando y devuelve cuánto pesó, su huella y sus primeros bytes. */
export async function writeFromStream(key: string, source: Readable): Promise<Written> {
  const target = storagePath(key);
  await mkdir(path.dirname(target), { recursive: true });
  const hash: Hash = createHash("sha256");
  let sizeBytes = 0;
  let head = Buffer.alloc(0);
  await pipeline(
    source,
    async function* (chunks: AsyncIterable<Buffer>) {
      for await (const chunk of chunks) {
        sizeBytes += chunk.byteLength;
        hash.update(chunk);
        if (head.byteLength < HEAD_BYTES) {
          head = Buffer.concat([head, chunk.subarray(0, HEAD_BYTES - head.byteLength)]);
        }
        yield chunk;
      }
    },
    createWriteStream(target)
  );
  return { sizeBytes, checksum: hash.digest("hex"), head };
}

/** Agrega un tramo al final de un archivo que se está subiendo por partes. */
export async function appendFromStream(key: string, offset: number, source: Readable, maxBytes: number): Promise<number> {
  let received = 0;
  await pipeline(
    source,
    async function* (chunks: AsyncIterable<Buffer>) {
      for await (const chunk of chunks) {
        received += chunk.byteLength;
        if (received > maxBytes) {
          throw new Error("El tramo es más grande de lo acordado");
        }
        yield chunk;
      }
    },
    createWriteStream(storagePath(key), { flags: "r+", start: offset })
  );
  return offset + received;
}

export function openFile(key: string, range?: { start: number; end: number }): ReadStream {
  return createReadStream(storagePath(key), range);
}

/** Para archivos chicos que se necesitan completos: una firma, el fondo de una constancia. */
export function readFromStorage(key: string): Promise<Buffer> {
  return readFile(storagePath(key));
}

/** Tamaño en disco, o null si el archivo ya no está. */
export async function storedSize(key: string): Promise<number | null> {
  try {
    const info = await stat(storagePath(key));
    return info.isFile() ? info.size : null;
  } catch {
    return null;
  }
}

export async function moveInStorage(from: string, to: string): Promise<void> {
  const target = storagePath(to);
  await mkdir(path.dirname(target), { recursive: true });
  await rename(storagePath(from), target);
}

export async function removeFromStorage(key: string): Promise<void> {
  await rm(storagePath(key), { force: true });
}

/** Espacio libre en el disco del servidor. */
export async function freeBytes(): Promise<number> {
  const root = storagePath("");
  await mkdir(root, { recursive: true });
  const disk = await statfs(root);
  return disk.bavail * disk.bsize;
}
