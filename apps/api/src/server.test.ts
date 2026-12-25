/** Lo que vale para toda la API: orígenes, cupo por persona, errores y encabezados. */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { signSession } from "./lib/auth.js";
import { readConfig } from "./lib/config.js";
import { buildServer, loggedUrl } from "./server.js";

const base = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://local/prueba",
  JWT_SECRET: "secreto-solo-para-pruebas-automaticas",
  WEB_PUBLIC_URL: "https://capacita.pruebas.local"
};

test("solo contesta a las páginas de la plataforma", async (context) => {
  const server = await buildServer(readConfig({ ...base, CORS_ORIGINS: "https://otra.pruebas.local,https://vista-*-equipo.pruebas.app" }));
  context.after(() => server.close());
  const allows = async (origin: string) => {
    const response = await server.inject({ method: "GET", url: "/health", headers: { origin } });
    return response.headers["access-control-allow-origin"] === origin;
  };
  assert.equal(await allows("https://capacita.pruebas.local"), true);
  assert.equal(await allows("https://otra.pruebas.local"), true);
  assert.equal(await allows("https://vista-abc-123-equipo.pruebas.app"), true);
  assert.equal(await allows("https://vista-abc.sitio.com/-equipo.pruebas.app"), false);
  assert.equal(await allows("https://tsc-capacita-falsa.vercel.app"), false);
  assert.equal(await allows("https://capacita.pruebas.local.sitio.com"), false);
});

test("cada persona tiene su cupo y los archivos no lo gastan", async (context) => {
  const server = await buildServer(readConfig({ ...base, RATE_LIMIT_MAX: "3" }));
  context.after(() => server.close());
  const call = (user: string | null, url = "/no-existe-pero-cuenta/me") =>
    server.inject({
      method: "GET",
      url,
      headers: user ? { authorization: `Bearer ${signSession(server, { id: user, tokenVersion: 0 })}` } : {}
    });
  server.get("/prueba", async () => ({ ok: true }));
  for (let index = 0; index < 3; index += 1) {
    assert.equal((await call("ana", "/prueba")).statusCode, 200);
  }
  const blocked = await call("ana", "/prueba");
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.json().code, "TOO_MANY");
  assert.match(blocked.json().error, /Espera un minuto/);
  assert.equal((await call("beto", "/prueba")).statusCode, 200);
  for (let index = 0; index < 6; index += 1) {
    assert.equal((await call("ana", "/health")).statusCode, 200);
  }
});

test("lo que responde no se guarda en el navegador y los errores se entienden", async (context) => {
  const server = await buildServer(readConfig(base));
  server.get("/truena", async () => {
    throw new Error("detalle interno que nadie debe ver");
  });
  context.after(() => server.close());

  const ok = await server.inject({ method: "GET", url: "/health" });
  assert.equal(ok.headers["cache-control"], "no-store");
  assert.equal(ok.headers["x-content-type-options"], "nosniff");

  const missing = await server.inject({ method: "GET", url: "/nada" });
  assert.equal(missing.statusCode, 404);
  assert.deepEqual(missing.json(), { error: "Esa dirección no existe.", code: "NOT_FOUND" });

  const broken = await server.inject({ method: "GET", url: "/truena" });
  assert.equal(broken.statusCode, 500);
  assert.doesNotMatch(broken.body, /detalle interno/);

  const malformed = await server.inject({
    method: "POST",
    url: "/truena",
    headers: { "content-type": "application/json" },
    payload: "{mal"
  });
  assert.ok(malformed.statusCode >= 400 && malformed.statusCode < 500);
  assert.match(malformed.json().error, /[a-záéíóú]/);
});

test("las respuestas largas viajan comprimidas", async (context) => {
  const server = await buildServer(readConfig(base));
  server.get("/larga", async () => ({ text: "capacitación ".repeat(500) }));
  context.after(() => server.close());
  const response = await server.inject({ method: "GET", url: "/larga", headers: { "accept-encoding": "gzip, br" } });
  assert.equal(response.headers["content-encoding"], "br");
  assert.ok(response.rawPayload.byteLength < 500);
});

test("en el registro queda qué se pidió, sin llaves ni datos de nadie", () => {
  assert.equal(loggedUrl("/people?search=Luis%20P%C3%A9rez&status=INVITED&page=2"), "/people?search&status&page");
  assert.equal(loggedUrl("/assets/a1/file?e=1790000000000&s=firma-del-enlace"), "/assets/a1/file?e&s");
  const key = randomBytes(32).toString("base64url");
  for (const [asked, noted] of [
    [`/auth/invitation/${key}?x=7221234567`, "/auth/invitation/[oculto]?x"],
    [`/auth/invitation/${key}/activate`, "/auth/invitation/[oculto]/activate"],
    [`/Auth//invitation/${key}`, "/Auth//invitation/[oculto]"],
    ["/people/cmy11n7j700047dbxl3d18gkq", "/people/cmy11n7j700047dbxl3d18gkq"]
  ] as const) {
    assert.equal(loggedUrl(asked), noted);
  }
  assert.equal(loggedUrl("/me"), "/me");
});
