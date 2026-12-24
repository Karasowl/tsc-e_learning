import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { readConfig } from "./config.js";

describe("config · storage driver", () => {
  const base = { DATABASE_URL: "postgresql://localhost:5433/tsc" };

  it("defaults STORAGE_DRIVER to local when unset", () => {
    assert.equal(readConfig({ ...base }).storageDriver, "local");
  });

  it("accepts local explicitly", () => {
    assert.equal(readConfig({ ...base, STORAGE_DRIVER: "local" }).storageDriver, "local");
  });

  it("rejects the unwired s3 driver instead of silently accepting it", () => {
    assert.throws(() => readConfig({ ...base, STORAGE_DRIVER: "s3" }));
  });
});

describe("config · rate limit", () => {
  const base = { DATABASE_URL: "postgresql://localhost:5433/tsc" };

  it("defaults the global rate limit to 300/min when unset", () => {
    assert.equal(readConfig({ ...base }).rateLimitMax, 300);
  });

  it("honors RATE_LIMIT_MAX so the e2e server can raise the global cap", () => {
    assert.equal(readConfig({ ...base, RATE_LIMIT_MAX: "100000" }).rateLimitMax, 100000);
  });
});

describe("config · producción", () => {
  const base = { DATABASE_URL: "postgresql://localhost:5433/tsc", NODE_ENV: "production" };
  const ready = {
    JWT_SECRET: "k9Zr2vQe7Lm4Xc8Tn1Wb6Yp3Hd5Sg0Jf",
    API_PUBLIC_URL: "https://api.pruebas.example",
    WEB_PUBLIC_URL: "https://pruebas.example"
  };

  it("no arranca con los valores de ejemplo que están en el repositorio", () => {
    for (const secret of [
      "dev-secret-change-this-before-production",
      "replace-with-a-long-random-secret",
      "CHANGE-ME-long-random-secret-min-32-chars"
    ]) {
      assert.throws(() => readConfig({ ...base, JWT_SECRET: secret }), /JWT_SECRET/);
    }
    assert.throws(() => readConfig({ ...base }), /JWT_SECRET/);
  });

  it("no sella constancias con el valor de ejemplo, y vacío es como no ponerlo", () => {
    assert.throws(() => readConfig({ ...base, ...ready, SEAL_SECRET: "CHANGE-ME-otro-secreto-largo-de-ejemplo" }), /SEAL_SECRET/);
    assert.equal(readConfig({ ...base, ...ready, SEAL_SECRET: "" }).sealSecret, ready.JWT_SECRET);
  });

  it("la sesión siempre vence", () => {
    assert.equal(readConfig({ ...base, ...ready, JWT_EXPIRES_IN: "" }).jwtExpiresIn, "30d");
    assert.equal(readConfig({ ...base, ...ready, JWT_EXPIRES_IN: "12h" }).jwtExpiresIn, "12h");
    for (const wrong of ["0d", "30", "30 días", "-1d", "nunca"]) {
      assert.throws(() => readConfig({ ...base, ...ready, JWT_EXPIRES_IN: wrong }), /JWT_EXPIRES_IN/, wrong);
    }
  });

  it("detrás del servidor intermedio usa la dirección real de cada persona, y nadie se inventa otra", async () => {
    const reader = async (env: NodeJS.ProcessEnv) => {
      const server = Fastify({ trustProxy: readConfig(env).trustProxy });
      server.get("/", (request) => request.ip);
      return async (remoteAddress: string, forwarded: string) =>
        (await server.inject({ url: "/", remoteAddress, headers: { "x-forwarded-for": forwarded } })).body;
    };
    for (const env of [{ ...base, ...ready }, { ...base, ...ready, TRUST_PROXY: "" }]) {
      const seen = await reader(env);
      assert.equal(await seen("172.18.0.2", "201.10.10.10"), "201.10.10.10");
      // Lo que la persona agregue por su cuenta queda a la izquierda y no cuenta.
      assert.equal(await seen("172.18.0.2", "8.8.8.8, 201.10.10.10"), "201.10.10.10");
      // Quien llega directo desde internet no puede decir que es otro.
      assert.equal(await seen("201.10.10.10", "8.8.8.8"), "201.10.10.10");
    }
    // Con otro servicio de internet delante, se agregan sus direcciones.
    const seen = await reader({ ...base, ...ready, TRUST_PROXY: "uniquelocal, 198.51.100.0/24" });
    assert.equal(await seen("172.18.0.2", "201.10.10.10, 198.51.100.7"), "201.10.10.10");
    assert.equal(await (await reader({ DATABASE_URL: base.DATABASE_URL }))("127.0.0.1", "8.8.8.8"), "127.0.0.1");
  });

  it("no arranca si las constancias y los correos fueran a llevar una dirección local", () => {
    assert.throws(() => readConfig({ ...base, ...ready, WEB_PUBLIC_URL: undefined }), /WEB_PUBLIC_URL/);
    assert.throws(() => readConfig({ ...base, ...ready, API_PUBLIC_URL: "http://127.0.0.1:4000" }), /API_PUBLIC_URL/);
  });
});
