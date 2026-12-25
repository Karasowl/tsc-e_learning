/**
 * Llena una base local con un año de datos de ejemplo, hechos con la propia API: lo que sale
 * aquí es lo que habría quedado si toda esa gente hubiera usado la plataforma.
 *
 *   pnpm db:seed                 en una base vacía
 *   pnpm db:seed --desde-cero    borra lo que haya en la base local y empieza de nuevo
 *
 * Solo corre contra una base de esta máquina. Tarda un par de minutos.
 */
import { rm } from "node:fs/promises";
import { getPrisma } from "@tsc-capacita/db";
import { hashApplicationPassword } from "@tsc-capacita/wp-compat";
import { readConfig } from "../src/lib/config.js";
import { prepareData } from "../src/lib/startup.js";
import { storagePath } from "../src/lib/storage.js";
import { buildServer } from "../src/server.js";
import { GUARDS, PASSWORD, SUPERADMIN } from "./cast.js";
import { apiClient } from "./client.js";
import { startClock } from "./clock.js";
import { createRandom } from "./random.js";
import { FIRST_DAY, readNotices, settleEmails, settleLogins, tellStory } from "./story.js";
import { summary } from "./summary.js";
import { momentOf, type World } from "./world.js";

function assertLocal(): void {
  const host = new URL(process.env.DATABASE_URL ?? "postgresql://sin-base").hostname;
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(host)) {
    throw new Error("Los datos de ejemplo solo van en una base de esta máquina, nunca en producción.");
  }
}

/** Borra todo lo de la base y los archivos que estaban registrados en ella. */
async function empty(): Promise<void> {
  const prisma = getPrisma();
  const files = await prisma.asset.findMany({ select: { storageKey: true } });
  await Promise.all(files.map(({ storageKey }) => rm(storagePath(storageKey), { force: true })));
  const tables = await prisma.$queryRaw<Array<{ name: string }>>`SELECT tablename AS name FROM pg_tables WHERE schemaname = current_schema()`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map(({ name }) => `"${name}"`).join(", ")}`);
}

assertLocal();
const prisma = getPrisma();
const server = await buildServer(
  // Sin registro de peticiones y sin el tope por minuto: aquí pasa un año en un minuto.
  readConfig({ ...process.env, NODE_ENV: "test", RATE_LIMIT_MAX: "1000000", SUPERADMIN_EMAIL: SUPERADMIN.email })
);
await server.ready();

if (process.argv.includes("--desde-cero")) {
  await empty();
}
if ((await prisma.user.count()) > 0) {
  console.log("La base ya tiene personas y no se tocó nada. Para borrarla y empezar de nuevo: pnpm db:seed --desde-cero");
} else {
  const end = new Date();
  const clock = await startClock(prisma, momentOf({ end }, FIRST_DAY, "08:00"));
  const { id } = await prisma.user.create({
    data: {
      email: SUPERADMIN.email,
      displayName: SUPERADMIN.name,
      jobTitle: SUPERADMIN.jobTitle,
      passwordHash: await hashApplicationPassword(PASSWORD)
    }
  });
  await prepareData();
  const world: World = {
    api: apiClient(server),
    clock,
    prisma,
    random: createRandom(2026),
    end,
    people: new Map([["irene", { id, name: SUPERADMIN.name }]]),
    guards: new Map(GUARDS.map((guard) => [guard.key, guard])),
    courses: new Map(),
    courseKeys: new Map(),
    services: new Map()
  };
  try {
    await tellStory(world);
    await settleEmails(world);
    await readNotices(world);
    await settleLogins(world);
  } finally {
    await clock.stop();
  }
  console.log(await summary(world));
}
await server.close();
await prisma.$disconnect();
