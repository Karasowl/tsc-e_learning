import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeCourseLock,
  computeExamLocked,
  computeSequentialLessons,
  computeStreak,
  visibleStreak
} from "./gating.js";

// ---------------------------------------------------------------------------
// computeCourseLock: candado por prerrequisitos de curso
// ---------------------------------------------------------------------------
describe("computeCourseLock", () => {
  it("sin prerrequisitos => desbloqueado", () => {
    const result = computeCourseLock([], new Set<string>());
    assert.equal(result.locked, false);
    assert.equal(result.lockReason, null);
  });

  it("prereq no completado => bloqueado, con el titulo en la razon", () => {
    const result = computeCourseLock(
      [{ requiresId: "c-prot", requiresTitle: "Proteccion Ejecutiva" }],
      new Set<string>()
    );
    assert.equal(result.locked, true);
    assert.equal(result.lockReason, 'Primero acredita "Proteccion Ejecutiva".');
  });

  it("prereq completado => desbloqueado", () => {
    const result = computeCourseLock(
      [{ requiresId: "c-prot", requiresTitle: "Proteccion Ejecutiva" }],
      new Set<string>(["c-prot"])
    );
    assert.equal(result.locked, false);
    assert.equal(result.lockReason, null);
  });

  it("varios prereqs, algunos faltantes => bloqueado y lista solo los faltantes", () => {
    const result = computeCourseLock(
      [
        { requiresId: "c-a", requiresTitle: "Curso A" },
        { requiresId: "c-b", requiresTitle: "Curso B" }
      ],
      new Set<string>(["c-a"])
    );
    assert.equal(result.locked, true);
    assert.match(result.lockReason ?? "", /Curso B/);
    assert.doesNotMatch(result.lockReason ?? "", /Curso A/);
  });

  it("varios prereqs faltantes => los dice todos en una frase", () => {
    const result = computeCourseLock(
      [
        { requiresId: "c-a", requiresTitle: "Curso A" },
        { requiresId: "c-b", requiresTitle: "Curso B" }
      ],
      new Set<string>()
    );
    assert.equal(result.lockReason, 'Primero acredita "Curso A" y "Curso B".');
  });

  it("todos los prereqs completados => desbloqueado", () => {
    const result = computeCourseLock(
      [
        { requiresId: "c-a", requiresTitle: "Curso A" },
        { requiresId: "c-b", requiresTitle: "Curso B" }
      ],
      new Set<string>(["c-a", "c-b"])
    );
    assert.equal(result.locked, false);
  });
});

// ---------------------------------------------------------------------------
// computeSequentialLessons: bloqueo secuencial de lecciones
// ---------------------------------------------------------------------------
describe("computeSequentialLessons", () => {
  it("la primera leccion siempre esta disponible", () => {
    const out = computeSequentialLessons([
      { id: "l1", completed: false },
      { id: "l2", completed: false }
    ]);
    assert.equal(out[0]!.available, true);
    assert.equal(out[0]!.locked, false);
  });

  it("la siguiente se bloquea si la anterior no esta completa", () => {
    const out = computeSequentialLessons([
      { id: "l1", completed: false },
      { id: "l2", completed: false }
    ]);
    assert.equal(out[1]!.available, false);
    assert.equal(out[1]!.locked, true);
  });

  it("se desbloquea en cadena a medida que se completan las anteriores", () => {
    const out = computeSequentialLessons([
      { id: "l1", completed: true },
      { id: "l2", completed: true },
      { id: "l3", completed: false }
    ]);
    assert.equal(out[0]!.available, true);
    assert.equal(out[1]!.available, true);
    assert.equal(out[2]!.available, true); // disponible porque las 2 anteriores estan completas
  });

  it("si agregan una clase en medio, lo ya visto sigue abierto y lo demas espera", () => {
    const out = computeSequentialLessons([
      { id: "l1", completed: true },
      { id: "nueva", completed: false },
      { id: "l3", completed: true },
      { id: "l4", completed: false }
    ]);
    assert.deepEqual(
      out.map((item) => item.available),
      [true, true, true, false]
    );
  });

  it("lista vacia => arreglo vacio", () => {
    assert.deepEqual(computeSequentialLessons([]), []);
  });
});

// ---------------------------------------------------------------------------
// computeExamLocked: candado del examen
// ---------------------------------------------------------------------------
describe("computeExamLocked", () => {
  it("todas las lecciones completas => examen desbloqueado", () => {
    assert.equal(computeExamLocked(3, 3), false);
  });

  it("faltan lecciones => examen bloqueado", () => {
    assert.equal(computeExamLocked(3, 2), true);
  });

  it("ninguna completa => examen bloqueado", () => {
    assert.equal(computeExamLocked(3, 0), true);
  });

  it("curso sin lecciones => examen desbloqueado (nada que exigir)", () => {
    assert.equal(computeExamLocked(0, 0), false);
  });
});

// ---------------------------------------------------------------------------
// Racha: dias seguidos en la hora de Mexico (seis horas menos que la universal)
// ---------------------------------------------------------------------------
describe("computeStreak", () => {
  const at = (iso: string) => new Date(iso);
  const after = (last: string | null, streak: number, now: string) =>
    computeStreak({ lastActiveDate: last ? at(last) : null, currentStreak: streak, now: at(now) });

  it("la primera actividad empieza la racha en 1", () => {
    const result = after(null, 0, "2026-07-17T18:00:00Z");
    assert.equal(result.currentStreak, 1);
    assert.equal(result.changed, true);
    assert.deepEqual(result.lastActiveDate, at("2026-07-17T18:00:00Z"));
  });

  it("otra actividad el mismo dia no suma", () => {
    const result = after("2026-07-17T14:00:00Z", 5, "2026-07-18T03:00:00Z"); // 8:00 y 21:00 del 17
    assert.equal(result.currentStreak, 5);
    assert.equal(result.changed, false);
  });

  it("al dia siguiente suma uno, aunque en hora universal ya sean dos dias", () => {
    const result = after("2026-07-17T04:00:00Z", 3, "2026-07-18T02:00:00Z"); // 16 a las 22:00 y 17 a las 20:00
    assert.equal(result.currentStreak, 4);
    assert.equal(result.changed, true);
  });

  it("con un dia en blanco vuelve a empezar", () => {
    assert.equal(after("2026-07-14T15:00:00Z", 8, "2026-07-17T15:00:00Z").currentStreak, 1);
  });

  it("una fecha en el futuro no la rompe", () => {
    assert.equal(after("2026-07-20T15:00:00Z", 8, "2026-07-17T15:00:00Z").currentStreak, 1);
  });

  it("lo que se ensena se apaga solo si ni ayer ni hoy hubo actividad", () => {
    const show = (last: string | null, now: string) =>
      visibleStreak({ lastActiveDate: last ? at(last) : null, currentStreak: 6, now: at(now) });
    assert.deepEqual(show("2026-07-17T15:00:00Z", "2026-07-17T20:00:00Z"), { days: 6, activeToday: true });
    assert.deepEqual(show("2026-07-17T15:00:00Z", "2026-07-18T20:00:00Z"), { days: 6, activeToday: false });
    assert.deepEqual(show("2026-07-17T15:00:00Z", "2026-07-19T20:00:00Z"), { days: 0, activeToday: false });
    assert.deepEqual(show(null, "2026-07-19T20:00:00Z"), { days: 0, activeToday: false });
  });
});
