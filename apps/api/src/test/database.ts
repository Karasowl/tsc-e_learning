/** Bases desechables en el servidor local, copiadas de una plantilla que se arma una sola vez. */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PrismaClient } from "@prisma/client";

const run = promisify(execFile);
const DB_PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../packages/db");

export const LOCAL_DATABASE = "postgresql://tsc_capacita:tsc_capacita_dev@localhost:5433/tsc_capacita";
export const SCHEMA_FILE = path.join(DB_PACKAGE, "prisma/schema.prisma");

export const isLocal = (url: string) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
export const shortHash = (parts: Array<string | Buffer>) =>
  parts.reduce((hash, part) => hash.update(part), createHash("sha256")).digest("hex").slice(0, 12);

export function withDatabase(url: string, name: string): string {
  const next = new URL(url);
  next.pathname = `/${name}`;
  return next.toString();
}

/** Con una sola conexión, los candados de abajo son de quien los pidió. */
export const adminClient = (source: string) =>
  new PrismaClient({ datasourceUrl: `${withDatabase(source, "postgres")}?connection_limit=1`, log: [] });

async function databaseExists(admin: PrismaClient, name: string): Promise<boolean> {
  const rows = await admin.$queryRaw<unknown[]>`SELECT 1 FROM pg_database WHERE datname = ${name}`;
  return rows.length > 0;
}

/**
 * Una plantilla por versión de lo que lleva. La arma el primero que llega, los demás esperan, y
 * al terminar se borran las de versiones anteriores.
 */
export async function ensureTemplate(
  admin: PrismaClient,
  input: { prefix: string; version: string; lock: number; build: (name: string) => Promise<void> }
): Promise<string> {
  const name = `${input.prefix}_${input.version}`;
  await admin.$executeRaw`SELECT pg_advisory_lock(${input.lock}::bigint)`;
  try {
    if (!(await databaseExists(admin, name))) {
      const building = `${name}_armando`;
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${building}"`);
      await input.build(building);
      await admin.$executeRawUnsafe(`ALTER DATABASE "${building}" RENAME TO "${name}"`);
      const old = await admin.$queryRaw<Array<{ datname: string }>>`
        SELECT datname FROM pg_database WHERE starts_with(datname, ${`${input.prefix}_`}) AND datname <> ${name}`;
      for (const { datname } of old) {
        await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${datname}"`).catch(() => undefined);
      }
    }
  } finally {
    await admin.$executeRaw`SELECT pg_advisory_unlock(${input.lock}::bigint)`;
  }
  return name;
}

/** Plantilla con las tablas y nada más. */
export async function tablesTemplate(admin: PrismaClient, source: string): Promise<string> {
  return ensureTemplate(admin, {
    prefix: "tsc_tpl",
    version: shortHash([await readFile(SCHEMA_FILE)]),
    lock: 734501,
    async build(name) {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
      await run("npx", ["prisma", "db", "push", "--skip-generate", "--schema", SCHEMA_FILE], {
        cwd: DB_PACKAGE,
        env: { ...process.env, DATABASE_URL: withDatabase(source, name) }
      });
    }
  });
}

export async function copyDatabase(admin: PrismaClient, name: string, template: string): Promise<void> {
  // Copiar la plantilla falla si alguien más la está copiando en ese instante.
  for (let attempt = 1; ; attempt += 1) {
    try {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}" TEMPLATE "${template}"`);
      return;
    } catch (error) {
      if (attempt >= 40) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 50 + attempt * 10));
    }
  }
}

/**
 * Borra una base desechable. Si justo la está limpiando el servidor hay que esperar un momento,
 * y si no se puede se queda ahí: una prueba que pasó no se da por fallida por eso.
 */
export async function dropDatabase(admin: PrismaClient, name: string): Promise<void> {
  for (let attempt = 1; attempt <= 20; attempt += 1) {
    try {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
  console.warn(`Quedó sin borrar la base de pruebas ${name}`);
}
