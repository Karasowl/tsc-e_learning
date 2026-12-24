import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { conflict } from "./http.js";
import { transaction } from "./notify.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const nameOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).displayName;

  test("dos operaciones que se estorban terminan bien las dos", async () => {
    const [one, two] = [await app.user(), await app.user()];
    let tries = 0;
    let arrived = 0;
    let open = () => {};
    const bothArrived = new Promise<void>((resolve) => (open = resolve));
    // Cada una aparta a una persona y espera a la que ya tiene la otra.
    const rename = (first: string, second: string, name: string) =>
      transaction(async (tx) => {
        tries += 1;
        await tx.user.update({ where: { id: first }, data: { displayName: name } });
        arrived += 1;
        if (arrived >= 2) {
          open();
        }
        await bothArrived;
        await tx.user.update({ where: { id: second }, data: { displayName: name } });
        return name;
      });
    const names = await Promise.all([rename(one.id, two.id, "Primera"), rename(two.id, one.id, "Segunda")]);
    assert.deepEqual(names, ["Primera", "Segunda"]);
    assert.equal(tries, 3);
    assert.equal(await nameOf(one.id), await nameOf(two.id));
  });

  test("lo que falla por otra razón no se repite ni deja nada a medias", async () => {
    const person = await app.user({ name: "Como Estaba" });
    let tries = 0;
    await assert.rejects(
      transaction(async (tx) => {
        tries += 1;
        await tx.user.update({ where: { id: person.id }, data: { displayName: "Otro" } });
        throw conflict("No se puede.", "PRUEBA");
      }),
      /No se puede/
    );
    assert.equal(tries, 1);
    assert.equal(await nameOf(person.id), "Como Estaba");
  });
}
