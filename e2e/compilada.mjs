/**
 * Compila la web como en producción y la enciende, para las pruebas de la app instalada:
 *
 *   node e2e/compilada.mjs 3005
 *
 * A quien trae la galleta `otra_version` le entrega otra versión de la app, como si se acabara de
 * publicar. Con --sin-compilar usa la que ya estaba compilada.
 */
import { execFileSync, spawn } from "node:child_process";
import { cpSync } from "node:fs";
import http from "node:http";
import path from "node:path";

const port = Number(process.argv[2] ?? 3005);
const web = path.resolve(import.meta.dirname, "../apps/web");
const built = path.join(web, ".next/standalone/apps/web");

if (!process.argv.includes("--sin-compilar")) {
  execFileSync("pnpm", ["build"], { cwd: web, stdio: "inherit", env: { ...process.env, NODE_ENV: "production", APP_VERSION: "primera" } });
}
// Lo mismo que hace apps/web/Dockerfile.
cpSync(path.join(web, ".next/static"), path.join(built, ".next/static"), { recursive: true });
cpSync(path.join(web, "public"), path.join(built, "public"), { recursive: true });

const inside = port + 1000;
const app = spawn(process.execPath, ["server.js"], {
  cwd: built,
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production", PORT: String(inside), HOSTNAME: "127.0.0.1" }
});
app.once("exit", (code) => process.exit(code ?? 1));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => app.kill());
}

http
  .createServer((request, response) => {
    const other = /\botra_version=(\w+)/.exec(request.headers.cookie ?? "")?.[1];
    const forward = http.request(
      { host: "127.0.0.1", port: inside, method: request.method, path: request.url, headers: { ...request.headers, "accept-encoding": "identity" } },
      async (answer) => {
        if (!other || request.url !== "/sw.js") {
          response.writeHead(answer.statusCode, answer.headers);
          answer.pipe(response);
          return;
        }
        const worker = Buffer.concat(await answer.toArray()).toString();
        const { "content-length": _, ...headers } = answer.headers;
        response.writeHead(answer.statusCode, headers).end(worker.replace(/^const VERSION = .*$/m, `const VERSION = "${other}";`));
      }
    );
    forward.once("error", () => response.writeHead(502).end());
    request.pipe(forward);
  })
  .listen(port);
