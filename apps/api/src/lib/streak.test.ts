import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { BADGES } from "./gamification.js";
import { transaction } from "./notify.js";
import { moveStreak } from "./streak.js";

const app = await startApp();
if (app) {
  test("la racha suma una vez por día de México y una petición atrasada no la regresa", async () => {
    const { prisma } = app;
    await prisma.achievement.createMany({ data: BADGES.map((badge) => ({ ...badge })) });
    const { id: userId } = await app.user({ currentStreak: 6, lastActiveDate: new Date("2026-12-22T18:00:00Z") });
    const study = (at: string) => transaction((tx) => moveStreak(tx, { userId, now: new Date(at) }));
    const saved = () =>
      prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { currentStreak: true, lastActiveDate: true } });

    // Antes y después de las 6 de la tarde: es el mismo día, aunque en hora universal ya cambió.
    await Promise.all([study("2026-12-23T23:50:00Z"), study("2026-12-24T00:10:00Z")]);
    assert.equal((await saved()).currentStreak, 7);
    assert.equal(await prisma.achievementAward.count({ where: { userId } }), 1);

    await study("2026-12-24T18:00:00Z");
    await study("2026-12-24T05:00:00Z");
    assert.deepEqual(await saved(), { currentStreak: 8, lastActiveDate: new Date("2026-12-24T18:00:00Z") });

    await study("2026-12-27T18:00:00Z");
    assert.equal((await saved()).currentStreak, 1);
  });
}
