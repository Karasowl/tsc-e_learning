import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addLocalMonths,
  atTime,
  daysUntil,
  endOfLocalDay,
  formatLongDate,
  fromLocal,
  isQuietHour,
  localDayKey,
  nextPushTime,
  startOfLocalDay
} from "./time.js";

const quiet = { enabled: true, from: 22, to: 7 };

test("a las 11 de la noche en México sigue siendo el mismo día aunque el servidor ya cambió", () => {
  const night = new Date("2026-12-24T05:00:00.000Z"); // 23 de diciembre, 11 p.m.
  assert.equal(localDayKey(night), "2026-12-23");
  assert.equal(startOfLocalDay(night).toISOString(), "2026-12-23T06:00:00.000Z");
});

test("un plazo de 15 días incluye el día 15 completo", () => {
  const start = new Date("2026-12-23T15:00:00.000Z");
  assert.equal(endOfLocalDay(start, 15).toISOString(), "2027-01-08T05:59:59.999Z");
});

test("los días que faltan se cuentan por calendario, no por horas", () => {
  const now = fromLocal(2026, 12, 23, 23, 30);
  assert.equal(daysUntil(fromLocal(2026, 12, 23, 23, 59), now), 0);
  assert.equal(daysUntil(fromLocal(2026, 12, 24, 0, 5), now), 1);
  assert.equal(daysUntil(fromLocal(2026, 12, 22, 23, 59), now), -1);
});

test("sumar meses no se brinca de mes", () => {
  assert.equal(localDayKey(addLocalMonths(fromLocal(2027, 1, 31, 12), 1)), "2027-02-28");
  assert.equal(localDayKey(addLocalMonths(fromLocal(2026, 12, 23, 12), 12)), "2027-12-23");
});

test("de noche el aviso se guarda para la mañana", () => {
  const night = fromLocal(2026, 12, 23, 23);
  const dawn = fromLocal(2026, 12, 24, 3);
  const noon = fromLocal(2026, 12, 24, 12);
  assert.equal(isQuietHour(night, quiet), true);
  assert.equal(isQuietHour(noon, quiet), false);
  assert.equal(nextPushTime(night, quiet).toISOString(), fromLocal(2026, 12, 24, 7).toISOString());
  assert.equal(nextPushTime(dawn, quiet).toISOString(), fromLocal(2026, 12, 24, 7).toISOString());
  assert.equal(nextPushTime(noon, quiet).toISOString(), noon.toISOString());
  assert.equal(isQuietHour(night, { ...quiet, enabled: false }), false);
});

test("la hora va con a.m. o p.m., y la una se dice en singular", () => {
  assert.equal(atTime(fromLocal(2026, 12, 23, 9, 30)), "a las 9:30 a.m.");
  assert.equal(atTime(fromLocal(2026, 12, 23, 13)), "a la 1:00 p.m.");
});

test("la fecha larga sale en español y en hora de México", () => {
  assert.equal(formatLongDate(new Date("2026-12-24T05:00:00.000Z")), "23 de diciembre de 2026");
});
