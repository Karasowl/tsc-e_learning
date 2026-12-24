import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { SETTINGS_SECTIONS, getSettings, resolveSettings, saveSettings, settingsSectionSchema, trafficLight } from "./settings.js";

test("sin nada guardado salen los valores de costumbre", () => {
  const settings = resolveSettings([]);
  assert.equal(settings.exam.passingPercent, 80);
  assert.equal(settings.exam.lockOnFail, true);
  assert.deepEqual(settings.light, { green: 90, yellow: 86 });
  assert.equal(settings.deadlines.defaultDueDays, 15);
  assert.equal(SETTINGS_SECTIONS.length, Object.keys(settings).length);
});

test("lo guardado manda y lo que falta se completa", () => {
  const settings = resolveSettings([{ key: "exam", value: { passingPercent: 90 } }]);
  assert.equal(settings.exam.passingPercent, 90);
  assert.equal(settings.exam.timeLimitMin, 20);
});

test("una sección dañada se ignora en vez de tirar la plataforma", () => {
  const settings = resolveSettings([
    { key: "light", value: { green: 50, yellow: 80 } },
    { key: "deadlines", value: "roto" }
  ]);
  assert.deepEqual(settings.light, { green: 90, yellow: 86 });
  assert.equal(settings.deadlines.defaultDueDays, 15);
});

test("el amarillo no puede empezar después del verde", () => {
  assert.equal(settingsSectionSchema("light").safeParse({ green: 80, yellow: 85 }).success, false);
});

test("semáforo: 90 verde, 86 a 89 amarillo, 85 o menos rojo, sin datos no hay color", () => {
  const light = { green: 90, yellow: 86 };
  assert.equal(trafficLight(100, light), "GREEN");
  assert.equal(trafficLight(90, light), "GREEN");
  assert.equal(trafficLight(89.4, light), "YELLOW");
  assert.equal(trafficLight(86, light), "YELLOW");
  assert.equal(trafficLight(85.4, light), "RED");
  assert.equal(trafficLight(0, light), "RED");
  assert.equal(trafficLight(null, light), "NONE");
});

const app = await startApp();
if (app) {
  test("con todas las conexiones ocupadas, los ajustes salen de la copia y se renuevan por detrás", async (context) => {
    const boss = await app.user({ roles: ["SUPERADMIN"] });
    const saved = await saveSettings("exam", { ...(await getSettings()).exam, passingPercent: 90 }, boss.id);
    await app.prisma.orgSetting.update({ where: { key: "exam" }, data: { value: { passingPercent: 95 } } });
    context.mock.timers.enable({ apis: ["Date"], now: Date.now() + 20_000 });
    // Es lo que pasa cuando un grupo entrega su examen al mismo tiempo: cada quien avisa con
    // su transacción abierta, y el aviso necesita saber las horas de descanso.
    const read = await Promise.all(
      Array.from({ length: 30 }, () =>
        app.prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SELECT pg_sleep(0.01)`;
            return (await getSettings()).exam.passingPercent;
          },
          { maxWait: 8_000 }
        )
      )
    );
    assert.equal(saved.exam.passingPercent, 90);
    assert.ok(read.includes(90), "no esperaron a que se volvieran a leer");
    // Lo que cambió otra copia de la API llega solo.
    for (let turn = 0; turn < 100 && (await getSettings()).exam.passingPercent !== 95; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal((await getSettings()).exam.passingPercent, 95);
  });
}
