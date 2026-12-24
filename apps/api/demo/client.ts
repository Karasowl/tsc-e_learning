/** Le habla a la API como lo haría la web, con la sesión de cada persona. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import type { FileLink, UploadSession } from "../src/contract.js";
import { signSession } from "../src/lib/auth.js";

const FILES = path.join(path.dirname(fileURLToPath(import.meta.url)), "files");

const MIME: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".webm": "video/webm",
  ".pdf": "application/pdf"
};

export type Who = { id: string; name: string };
export type Client = ReturnType<typeof apiClient>;
export type DemoFile = { name: string; type: string; bytes: Buffer };

/** Un archivo de demo/files/ */
export async function demoFile(name: string): Promise<DemoFile> {
  return { name, type: MIME[path.extname(name)] ?? "application/octet-stream", bytes: await readFile(path.join(FILES, name)) };
}

export function apiClient(server: FastifyInstance) {
  async function call<T>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    who: Who | null,
    payload?: object,
    headers: Record<string, string> = {}
  ): Promise<T> {
    // Se firma cada vez: en la historia pasan meses y una sesión no dura tanto.
    const user = who ? await getPrisma().user.findUniqueOrThrow({ where: { id: who.id }, select: { id: true, tokenVersion: true } }) : null;
    const response = await server.inject({
      method,
      url,
      headers: { ...(user ? { authorization: `Bearer ${signSession(server, user)}` } : {}), ...headers },
      ...(payload === undefined ? {} : { payload })
    });
    if (response.statusCode >= 400) {
      throw new Error(`${method} ${url} de ${who?.name ?? "nadie"} respondió ${response.statusCode}: ${response.body.slice(0, 600)}`);
    }
    return String(response.headers["content-type"]).includes("json") ? (response.json() as T) : (response.rawPayload as T);
  }

  /** `who` es null para lo que se hace sin haber entrado. */
  const as = (who: Who | null) => ({
    get: <T>(url: string) => call<T>("GET", url, who),
    post: <T>(url: string, body: object = {}) => call<T>("POST", url, who, body),
    put: <T>(url: string, body: object = {}) => call<T>("PUT", url, who, body),
    delete: <T>(url: string) => call<T>("DELETE", url, who),

    upload<T>(url: string, file: DemoFile, fields: Record<string, string> = {}) {
      const boundary = "----datos-de-ejemplo";
      const head = Object.entries(fields)
        .map(([key, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`)
        .join("");
      const payload = Buffer.concat([
        Buffer.from(
          `${head}--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`
        ),
        file.bytes,
        Buffer.from(`\r\n--${boundary}--\r\n`)
      ]);
      return call<T>("POST", url, who, payload, { "content-type": `multipart/form-data; boundary=${boundary}` });
    },

    /** Por tramos, como suben los videos. */
    async uploadLarge(file: DemoFile, courseId: string) {
      const session = await call<UploadSession>("POST", "/assets/uploads", who, { name: file.name, sizeBytes: file.bytes.length });
      for (let offset = 0; offset < file.bytes.length; offset += session.partBytes) {
        const part = file.bytes.subarray(offset, offset + session.partBytes);
        await call("PUT", `/assets/uploads/${session.id}?offset=${offset}`, who, part, { "content-type": "application/octet-stream" });
      }
      return call<FileLink>("POST", `/assets/uploads/${session.id}/finish`, who, { courseId });
    }
  });

  return { as };
}
