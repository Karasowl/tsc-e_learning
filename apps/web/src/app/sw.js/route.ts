import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Se arma una vez, al compilar: con otra versión cambia el archivo y el teléfono se entera. */
export const dynamic = "force-static";

export async function GET() {
  const worker = await readFile(join(process.cwd(), "src/pwa/worker.js"), "utf8");
  return new Response(`const VERSION = ${JSON.stringify(process.env.NEXT_PUBLIC_VERSION)};\n${worker}`, {
    headers: {
      "content-type": "application/javascript; charset=utf-8",
      "cache-control": "no-cache, no-store, must-revalidate",
      "service-worker-allowed": "/"
    }
  });
}
