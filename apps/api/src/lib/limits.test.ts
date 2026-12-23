import assert from "node:assert/strict";
import { test } from "node:test";
import { AttemptLimiter } from "./limits.js";

test("cierra la puerta al llegar al tope y la abre cuando pasa el tiempo", () => {
  const limiter = new AttemptLimiter(3, 15 * 60_000);
  const start = 1_000_000;
  for (let index = 0; index < 3; index += 1) {
    limiter.assertAllowed("ana", start);
    limiter.fail("ana", start);
  }
  assert.throws(() => limiter.assertAllowed("ana", start + 60_000), /Espera 14 minutos/);
  assert.throws(() => limiter.assertAllowed("ana", start + 14.5 * 60_000), /Espera 1 minuto /);
  limiter.assertAllowed("beto", start);
  limiter.assertAllowed("ana", start + 15 * 60_000);
});

test("entrar bien borra los fallos anteriores", () => {
  const limiter = new AttemptLimiter(2, 60_000);
  limiter.fail("ana", 0);
  limiter.clear("ana");
  limiter.fail("ana", 1);
  limiter.assertAllowed("ana", 2);
});

test("no crece sin fin aunque lleguen miles de claves distintas", () => {
  const limiter = new AttemptLimiter(2, 60_000);
  for (let index = 0; index < 25_000; index += 1) {
    limiter.fail(`clave-${index}`, 0);
  }
  const size = (limiter as unknown as { counters: Map<string, unknown> }).counters.size;
  assert.ok(size <= 10_000, `quedaron ${size}`);
});
