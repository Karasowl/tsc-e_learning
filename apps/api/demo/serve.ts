/**
 * Enciende la API con su propia copia de los datos de ejemplo, sin tocar la base de trabajo.
 * Es la que usan las pruebas de punta a punta.
 *
 *   pnpm --filter @tsc-capacita/api demo:serve 4100
 *
 * Los datos se siembran una vez en una plantilla, que tarda un par de minutos, y de ahí se copian en un
 * instante cada vez que se enciende. Se vuelven a sembrar si cambian las tablas o los datos de
 * ejemplo, y también cada día, porque su historia termina el día en que se sembraron.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateVAPIDKeys } from "web-push";
import { localDayKey } from "../src/lib/time.js";
import { LOCAL_DATABASE, SCHEMA_FILE, adminClient, copyDatabase, ensureTemplate, isLocal, shortHash, tablesTemplate, withDatabase } from "../src/test/database.js";

const DEMO = path.dirname(fileURLToPath(import.meta.url));
const SECRET = "secreto-solo-para-datos-de-ejemplo";
const PREFIX = "tsc_ejemplo";
const filesOf = (name: string) => path.join(tmpdir(), "tsc-demo", name);

async function version(): Promise<string> {
  const names = (await readdir(DEMO, { recursive: true })).filter((name) => /\.(ts|webp|png|webm|pdf)$/.test(name)).sort();
  const contents = await Promise.all([SCHEMA_FILE, ...names.map((name) => path.join(DEMO, name))].map((file) => readFile(file)));
  return shortHash([localDayKey(new Date()), ...contents]);
}

function seed(database: string, files: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", path.join(DEMO, "seed.ts")], {
      cwd: path.dirname(DEMO),
      env: { ...process.env, DATABASE_URL: database, LOCAL_STORAGE_ROOT: files, JWT_SECRET: SECRET },
      stdio: "inherit"
    });
    child.once("error", reject);
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error("No se pudieron sembrar los datos de ejemplo."))));
  });
}

const port = Number(process.argv[2] ?? 4100);
const source = process.env.DATABASE_URL || LOCAL_DATABASE;
if (!isLocal(source)) {
  throw new Error("Los datos de ejemplo solo van en una base de esta máquina.");
}
const admin = adminClient(source);
const today = await version();
const templateFiles = path.join(filesOf("plantilla"), today);
if (!existsSync(templateFiles)) {
  // Los archivos viven en la carpeta temporal. Si se borraron, la plantilla ya no sirve sola.
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${PREFIX}_${today}"`);
}
const template = await ensureTemplate(admin, {
  prefix: PREFIX,
  version: today,
  lock: 734503,
  async build(name) {
    console.log("Sembrando los datos de ejemplo. Tarda un par de minutos y solo pasa la primera vez del día.");
    await rm(filesOf("plantilla"), { recursive: true, force: true });
    await copyDatabase(admin, name, await tablesTemplate(admin, source));
    await seed(withDatabase(source, name), templateFiles);
  }
});

const name = `tsc_e2e_${port}`;
const files = filesOf(name);
await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
await copyDatabase(admin, name, template);
await admin.$disconnect();
await rm(files, { recursive: true, force: true });
await cp(templateFiles, files, { recursive: true });

const push = generateVAPIDKeys();
Object.assign(process.env, {
  NODE_ENV: "development",
  API_PORT: String(port),
  DATABASE_URL: withDatabase(source, name),
  LOCAL_STORAGE_ROOT: files,
  JWT_SECRET: SECRET,
  // La página cree que habla con la API de siempre: el navegador de las pruebas la manda para acá.
  API_PUBLIC_URL: "http://localhost:4000",
  WEB_PUBLIC_URL: "http://localhost:3000",
  RATE_LIMIT_MAX: "100000",
  VAPID_PUBLIC_KEY: push.publicKey,
  VAPID_PRIVATE_KEY: push.privateKey,
  VAPID_SUBJECT: "mailto:pruebas@tsc.local"
});
await import("../src/index.js");
