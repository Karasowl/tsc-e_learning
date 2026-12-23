import assert from "node:assert/strict";
import { test } from "node:test";
import { SETTINGS_SECTIONS, resolveSettings, settingsSectionSchema, trafficLight } from "./settings.js";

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
