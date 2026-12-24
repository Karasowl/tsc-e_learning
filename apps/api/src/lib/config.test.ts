import { describe, it } from "node:test";
import assert from "node:assert/strict";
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

  it("detrás del servidor intermedio usa la dirección real de cada persona", () => {
    assert.equal(readConfig({ ...base, ...ready }).trustProxyHops, 1);
    assert.equal(readConfig({ DATABASE_URL: base.DATABASE_URL }).trustProxyHops, 0);
  });

  it("no arranca si las constancias y los correos fueran a llevar una dirección local", () => {
    assert.throws(() => readConfig({ ...base, ...ready, WEB_PUBLIC_URL: undefined }), /WEB_PUBLIC_URL/);
    assert.throws(() => readConfig({ ...base, ...ready, API_PUBLIC_URL: "http://127.0.0.1:4000" }), /API_PUBLIC_URL/);
  });
});
