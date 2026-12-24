import assert from "node:assert/strict";
import { test } from "node:test";
import { AttemptLimiter, networkOf } from "./limits.js";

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

test("perdonar quita un fallo y nunca deja saldo a favor", () => {
  const limiter = new AttemptLimiter(2, 60_000);
  limiter.forgive("ana");
  limiter.fail("ana", 0);
  limiter.forgive("ana");
  limiter.forgive("ana");
  limiter.fail("ana", 1);
  limiter.assertAllowed("ana", 2);
  limiter.fail("ana", 3);
  assert.throws(() => limiter.assertAllowed("ana", 4));
});

test("cambiar de dirección dentro de la misma casa no estrena intentos", () => {
  const home = networkOf("2806:10a6:8:51c0:aaaa:1:2:3");
  for (const same of ["2806:10a6:8:51c0::1", "2806:10A6:0008:51C0:ffff:ffff:ffff:ffff", "2806:10a6:8:51c0::1%eth0"]) {
    assert.equal(networkOf(same), home, same);
  }
  assert.notEqual(networkOf("2806:10a6:8:51c1::1"), home);
  assert.equal(networkOf("::ffff:201.10.10.10"), networkOf("201.10.10.10"));
  assert.notEqual(networkOf("201.10.10.11"), networkOf("201.10.10.10"));
  assert.notEqual(networkOf("::1"), networkOf("2806::1"));
});

test("no crece sin fin aunque lleguen miles de claves distintas", () => {
  const limiter = new AttemptLimiter(2, 60_000);
  for (let index = 0; index < 25_000; index += 1) {
    limiter.fail(`clave-${index}`, 0);
  }
  const size = (limiter as unknown as { counters: Map<string, unknown> }).counters.size;
  assert.ok(size <= 10_000, `quedaron ${size}`);
});
