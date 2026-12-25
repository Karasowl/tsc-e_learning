import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import {
  RANKS,
  detectAscension,
  grantXp,
  ledgerSourceId,
  rankInfo,
  sumPoints,
  totalXp,
  LEDGER_SOURCE
} from "./gamification.js";

// ---------------------------------------------------------------------------
// Fake Prisma (solo AchievementEvent) que replica la restriccion unica
// @@unique([sourceSystem, sourceId]) en memoria, para probar la idempotencia
// del ledger sin depender de una base de datos viva. Un duplicado se omite, igual
// que createMany con skipDuplicates.
// ---------------------------------------------------------------------------
type Row = { id: string; userId: string; points: number; title: string; sourceSystem: string; sourceId: string };

function makeFakePrisma(seedRows: Array<{ userId: string; points: number; title?: string }> = []) {
  const rows: Row[] = [];
  let seq = 0;

  for (const seed of seedRows) {
    seq += 1;
    rows.push({
      id: `seed-${seq}`,
      userId: seed.userId,
      points: seed.points,
      title: seed.title ?? "seed",
      sourceSystem: "seed",
      sourceId: `seed-${seq}`
    });
  }

  const achievementEvent = {
    createMany: async ({ data }: { data: Array<Omit<Row, "id">> }) => {
      const fresh = data.filter(
        (item) => !rows.some((row) => row.sourceSystem === item.sourceSystem && row.sourceId === item.sourceId)
      );
      for (const item of fresh) {
        seq += 1;
        rows.push({ id: `evt-${seq}`, ...item });
      }
      return { count: fresh.length };
    },
    findUnique: async ({
      where
    }: {
      where: { sourceSystem_sourceId: { sourceSystem: string; sourceId: string } };
    }) => {
      const { sourceSystem, sourceId } = where.sourceSystem_sourceId;
      return rows.find((row) => row.sourceSystem === sourceSystem && row.sourceId === sourceId) ?? null;
    },
    aggregate: async ({ where }: { where: { userId: string } }) => {
      const sum = rows.filter((row) => row.userId === where.userId).reduce((total, row) => total + row.points, 0);
      return { _sum: { points: rows.some((row) => row.userId === where.userId) ? sum : null } };
    }
  };

  return { fake: { achievementEvent } as unknown as PrismaClient, rows };
}

describe("rankInfo", () => {
  it("mapea 450 XP al rango Bronce avanzando hacia Plata", () => {
    const info = rankInfo(450);
    assert.equal(info.name, "Bronce");
    assert.equal(info.level, 2);
    assert.equal(info.next, 1000);
    assert.equal(info.nextName, "Plata");
    assert.equal(info.toNext, 550);
    assert.equal(info.xp, 450);
    // (450 - 400) / (1000 - 400) = 50/600 = 8.33%
    assert.equal(info.percent, 8.33);
  });

  it("ubica 0 XP en Hierro con 0% de avance", () => {
    const info = rankInfo(0);
    assert.equal(info.name, "Hierro");
    assert.equal(info.level, 1);
    assert.equal(info.next, 400);
    assert.equal(info.toNext, 400);
    assert.equal(info.percent, 0);
  });

  it("trata cada umbral exacto como inicio del nuevo rango", () => {
    const expected = [
      { floor: 0, name: "Hierro", level: 1, terminal: false },
      { floor: 400, name: "Bronce", level: 2, terminal: false },
      { floor: 1000, name: "Plata", level: 3, terminal: false },
      { floor: 1500, name: "Oro", level: 4, terminal: false },
      { floor: 2400, name: "Platino", level: 5, terminal: false },
      { floor: 3600, name: "Diamante", level: 6, terminal: true }
    ];
    for (const rank of expected) {
      const info = rankInfo(rank.floor);
      assert.equal(info.name, rank.name, `nombre en ${rank.floor}`);
      assert.equal(info.level, rank.level, `nivel en ${rank.floor}`);
      // Al inicio de un rango intermedio el avance es 0%; el rango maximo satura en 100%.
      assert.equal(info.percent, rank.terminal ? 100 : 0, `percent en el umbral ${rank.floor}`);
    }
  });

  it("un XP por debajo de un umbral sigue en el rango anterior", () => {
    assert.equal(rankInfo(399).name, "Hierro");
    assert.equal(rankInfo(399).percent, 99.75); // 399/400
    assert.equal(rankInfo(999).name, "Bronce");
    assert.equal(rankInfo(1499).name, "Plata");
    assert.equal(rankInfo(3599).name, "Platino");
  });

  it("satura en el rango maximo: next/toNext null y percent 100", () => {
    const top = rankInfo(3600);
    assert.equal(top.name, "Diamante");
    assert.equal(top.level, 6);
    assert.equal(top.next, null);
    assert.equal(top.toNext, null);
    assert.equal(top.percent, 100);

    const beyond = rankInfo(99999);
    assert.equal(beyond.name, "Diamante");
    assert.equal(beyond.next, null);
    assert.equal(beyond.percent, 100);
  });

  it("es total ante entradas invalidas (negativo / NaN => Hierro 0)", () => {
    assert.equal(rankInfo(-50).name, "Hierro");
    assert.equal(rankInfo(-50).xp, 0);
    assert.equal(rankInfo(Number.NaN).name, "Hierro");
    assert.equal(rankInfo(Number.NaN).xp, 0);
  });

  it("los umbrales del motor coinciden con el diseño de la carrera", () => {
    assert.deepEqual(
      RANKS.map((rank) => [rank.floor, rank.name]),
      [
        [0, "Hierro"],
        [400, "Bronce"],
        [1000, "Plata"],
        [1500, "Oro"],
        [2400, "Platino"],
        [3600, "Diamante"]
      ]
    );
  });
});

describe("detectAscension", () => {
  it("detecta el ascenso al cruzar 400 hacia Bronce (395 -> 405)", () => {
    const result = detectAscension(395, 405);
    assert.equal(result.ascended, true);
    assert.equal(result.rankName, "Bronce");
  });

  it("cuenta el umbral exacto como ascenso (399 -> 400 = Bronce)", () => {
    const result = detectAscension(399, 400);
    assert.equal(result.ascended, true);
    assert.equal(result.rankName, "Bronce");
  });

  it("detecta el ascenso al cruzar 1000 hacia Plata (995 -> 1005)", () => {
    const result = detectAscension(995, 1005);
    assert.equal(result.ascended, true);
    assert.equal(result.rankName, "Plata");
  });

  it("sumar XP sin cruzar umbral no es ascenso (450 -> 460 sigue Bronce)", () => {
    const result = detectAscension(450, 460);
    assert.equal(result.ascended, false);
    assert.equal(result.rankName, "Bronce");
  });

  it("sin delta no hay ascenso (500 -> 500)", () => {
    const result = detectAscension(500, 500);
    assert.equal(result.ascended, false);
    assert.equal(result.rankName, "Bronce");
  });

  it("es total ante entradas invalidas: negativo/NaN se tratan como 0, no lanza", () => {
    assert.doesNotThrow(() => detectAscension(Number.NaN, Number.NaN));
    // NaN antes y despues => ambos Hierro (0 XP), sin ascenso.
    const nanResult = detectAscension(Number.NaN, Number.NaN);
    assert.equal(nanResult.ascended, false);
    assert.equal(nanResult.rankName, "Hierro");
    // Negativo antes se comporta como 0 (Hierro); cruzar a 405 asciende a Bronce.
    const negResult = detectAscension(-50, 405);
    assert.equal(negResult.ascended, true);
    assert.equal(negResult.rankName, "Bronce");
  });
});

describe("ledger de XP", () => {
  it("ledgerSourceId namespacea la clave por usuario", () => {
    assert.equal(ledgerSourceId("u1", "LESSON:l1"), "u1:LESSON:l1");
    assert.notEqual(ledgerSourceId("u1", "LESSON:l1"), ledgerSourceId("u2", "LESSON:l1"));
  });

  it("sumPoints calcula el XP total como suma de puntos", () => {
    assert.equal(sumPoints([]), 0);
    assert.equal(sumPoints([{ points: 50 }, { points: 100 }, { points: 150 }, { points: 150 }]), 450);
  });

  it("totalXp = suma de AchievementEvent.points del usuario (historial incluido)", async () => {
    const { fake } = makeFakePrisma([
      { userId: "guardia", points: 50 },
      { userId: "guardia", points: 100 },
      { userId: "guardia", points: 150 },
      { userId: "guardia", points: 150 },
      { userId: "otro", points: 999 }
    ]);
    assert.equal(await totalXp(fake, "guardia"), 450);
    assert.equal(await totalXp(fake, "otro"), 999);
    assert.equal(await totalXp(fake, "sin-eventos"), 0);
  });

  it("otorgar dos veces la misma clave = un solo evento (idempotente)", async () => {
    const { fake, rows } = makeFakePrisma([
      { userId: "guardia", points: 50 },
      { userId: "guardia", points: 100 },
      { userId: "guardia", points: 150 },
      { userId: "guardia", points: 150 }
    ]);

    const first = await grantXp(fake, { userId: "guardia", key: "LESSON:l1", points: 10, title: "Leccion" });
    assert.equal(first.created, true);
    assert.equal(first.xpDelta, 10);
    assert.equal(first.xpTotal, 460);

    const second = await grantXp(fake, { userId: "guardia", key: "LESSON:l1", points: 10, title: "Leccion" });
    assert.equal(second.created, false, "el segundo otorgamiento no debe crear otro evento");
    assert.equal(second.xpDelta, 0, "sin XP adicional al re-otorgar");
    assert.equal(second.xpTotal, 460, "el total no cambia");

    // Exactamente un evento con esa clave idempotente.
    const ledgerRows = rows.filter((row) => row.sourceSystem === LEDGER_SOURCE && row.sourceId === "guardia:LESSON:l1");
    assert.equal(ledgerRows.length, 1);
  });

  it("distingue claves y usuarios distintos (no colisionan)", async () => {
    const { fake, rows } = makeFakePrisma();
    await grantXp(fake, { userId: "u1", key: "LESSON:l1", points: 10, title: "L1" });
    await grantXp(fake, { userId: "u1", key: "CERT:c1", points: 240, title: "Cert" });
    await grantXp(fake, { userId: "u2", key: "LESSON:l1", points: 10, title: "L1" });

    assert.equal(await totalXp(fake, "u1"), 250);
    assert.equal(await totalXp(fake, "u2"), 10);
    assert.equal(rows.filter((row) => row.sourceSystem === LEDGER_SOURCE).length, 3);
  });
});
