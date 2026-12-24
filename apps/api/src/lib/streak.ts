/** Racha de días seguidos. Se mueve cuando la persona termina algo, no por abrir la app. */
import { awardStreakBadges } from "./gamification.js";
import { computeStreak } from "./gating.js";
import type { Db } from "./notify.js";

/** Hay que llamarla dentro de una transacción. */
export async function moveStreak(tx: Db, input: { userId: string; now: Date }): Promise<void> {
  const { userId, now } = input;
  const person = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { currentStreak: true, lastActiveDate: true }
  });
  const { lastActiveDate } = person;
  const streak = computeStreak({ ...person, now });
  // Solo hacia adelante: una petición que se tardó en llegar no regresa la fecha.
  if (!streak.changed || (lastActiveDate && lastActiveDate > now)) {
    return;
  }
  // Si otra petición ya contó este día, no hay nada que sumar.
  const { count } = await tx.user.updateMany({
    where: { id: userId, lastActiveDate },
    data: { currentStreak: streak.currentStreak, lastActiveDate: streak.lastActiveDate }
  });
  if (count === 1) {
    await awardStreakBadges(tx, { userId, streak: streak.currentStreak, now });
  }
}
