import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { matchesSearch, normalizeText, peopleMatching } from "./search.js";

test("ignora acentos, mayúsculas, espacios de más y el orden de las palabras", () => {
  assert.equal(normalizeText("  Peña   NÚÑEZ "), "pena nunez");
  assert.equal(matchesSearch("nunez ana", "Ana Peña Núñez", null), true);
  assert.equal(matchesSearch("ana lopez", "Ana Peña"), false);
  assert.equal(matchesSearch("", "lo que sea"), true);
});

const app = await startApp();
if (app) {
  test("encuentra personas por nombre, número, correo o celular", async () => {
    const ana = await app.user({ name: "Ana Peña Núñez", employeeCode: "TSC-0042", phone: "7221234567" });
    await app.user({ name: "Beto 100% Ríos" });
    const find = async (text: string) =>
      (await app.prisma.user.findMany({ where: await peopleMatching(text), select: { displayName: true } })).map((row) => row.displayName);
    for (const text of ["peña", "PENA", "nunez ana", "0042", "7221234567"]) {
      assert.deepEqual(await find(text), [ana.displayName], text);
    }
    assert.deepEqual(await find("100%"), ["Beto 100% Ríos"]);
    assert.deepEqual(await find("_"), []);
    assert.equal((await find("")).length, 2);
  });
}
