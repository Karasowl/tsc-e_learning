import assert from "node:assert/strict";
import { test } from "node:test";
import { accreditedOn, type TrainingHistory } from "./accredited-on.js";

const day = (value: string) => new Date(`${value}T18:00:00.000Z`);

const open = {
  status: "ACTIVE" as const,
  cycle: 1,
  enrolledAt: day("2026-01-05"),
  completedAt: null,
  accreditedAt: null,
  accreditedUntil: null,
  scorePercent: null
};
const empty: TrainingHistory = { enrollment: undefined, cycles: [], certificates: [], validityMonths: null };

test("cuenta lo que estaba vigente ese día, no lo de hoy", () => {
  assert.equal(accreditedOn(empty, day("2026-06-30")), null);
  assert.equal(accreditedOn({ ...empty, enrollment: open }, day("2026-06-30")), null);

  const done = { ...open, status: "COMPLETED" as const, completedAt: day("2026-07-02"), accreditedAt: day("2026-07-02"), scorePercent: 90 };
  // Acreditó dos días después del corte.
  assert.equal(accreditedOn({ ...empty, enrollment: done }, day("2026-06-30")), null);
  assert.deepEqual(accreditedOn({ ...empty, enrollment: done }, day("2026-07-31")), { at: day("2026-07-02"), scorePercent: 90, revoked: false });
  // Hoy ya venció, pero ese día valía.
  const expired = { ...done, accreditedUntil: day("2026-09-01") };
  assert.ok(accreditedOn({ ...empty, enrollment: expired }, day("2026-08-15")));
  assert.equal(accreditedOn({ ...empty, enrollment: expired }, day("2026-09-15")), null);
});

test("quien renovó sigue contando con la vuelta que tenía entonces", () => {
  const first = { cycle: 1, completedAt: day("2025-03-01"), scorePercent: 82 };
  const renewed = { ...open, cycle: 2, status: "COMPLETED" as const, completedAt: day("2026-04-10"), accreditedAt: day("2026-04-10"), scorePercent: 97 };

  // Sin constancia de aquella vuelta, vale lo que dura el curso: hasta el 1 de marzo de 2026.
  const history = { ...empty, enrollment: renewed, cycles: [first], validityMonths: 12 };
  assert.equal(accreditedOn(history, day("2026-02-15"))?.scorePercent, 82);
  assert.equal(accreditedOn(history, day("2026-03-20")), null);
  assert.equal(accreditedOn(history, day("2026-04-30"))?.scorePercent, 97);

  // Con constancia, manda la fecha que dice el papel, también si no caduca.
  const papers = [{ cycle: 1, status: "ISSUED" as const, validUntil: null }];
  assert.equal(accreditedOn({ ...history, certificates: papers }, day("2026-03-20"))?.scorePercent, 82);

  // A media renovación, la fecha hasta la que vale está en la asignación.
  const renewing = { ...open, cycle: 2, accreditedAt: first.completedAt, accreditedUntil: day("2026-05-01") };
  assert.equal(accreditedOn({ ...history, enrollment: renewing }, day("2026-04-20"))?.scorePercent, 82);
  assert.equal(accreditedOn({ ...history, enrollment: renewing }, day("2026-05-20")), null);
  // Lo mismo en los datos de antes, que no guardaban las vueltas.
  assert.ok(accreditedOn({ ...empty, enrollment: renewing }, day("2026-04-20")));
});

test("una constancia revocada se nota, salvo que se haya emitido otra", () => {
  const done = { ...open, status: "COMPLETED" as const, completedAt: day("2026-07-02"), accreditedAt: day("2026-07-02") };
  const revoked = { cycle: 1, status: "REVOKED" as const, validUntil: null };
  assert.equal(accreditedOn({ ...empty, enrollment: done, certificates: [revoked] }, day("2026-07-31"))?.revoked, true);
  const again = [revoked, { cycle: 1, status: "ISSUED" as const, validUntil: null }];
  assert.equal(accreditedOn({ ...empty, enrollment: done, certificates: again }, day("2026-07-31"))?.revoked, false);
  // En pausa sigue contando lo que terminó, y sigue sin contar si se la revocaron.
  const paused = { ...done, status: "SUSPENDED" as const };
  assert.equal(accreditedOn({ ...empty, enrollment: paused }, day("2026-07-31"))?.revoked, false);
  assert.equal(accreditedOn({ ...empty, enrollment: paused, certificates: [revoked] }, day("2026-07-31"))?.revoked, true);
});
