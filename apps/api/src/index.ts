import { getPrisma } from "@tsc-capacita/db";
import { readConfig } from "./lib/config.js";
import { startJobs } from "./lib/jobs.js";
import { prepareData } from "./lib/startup.js";
import { buildServer } from "./server.js";

const config = readConfig();
const server = await buildServer(config);

let jobs: ReturnType<typeof startJobs> | undefined;
server.addHook("onClose", async () => {
  await jobs?.stop();
  await getPrisma().$disconnect();
});

// Al actualizar, se terminan las peticiones en curso (un examen que se está entregando)
// antes de apagar.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    server.close().then(
      () => process.exit(0),
      () => process.exit(1)
    );
  });
}

try {
  await prepareData(server.log);
  jobs = startJobs(server.log);
  await server.listen({ host: "0.0.0.0", port: config.apiPort });
} catch (error) {
  server.log.error(error);
  process.exit(1);
}
