/** Capacitaciones en sitio a las que está convocada una persona y que todavía no terminan. */
import { getPrisma } from "@tsc-capacita/db";
import type { SessionRow } from "../contract.js";
import { endOfLocalDay } from "./time.js";
import { sessionRow, sessionSelect } from "./views.js";

const DAY_MS = 86_400_000;

export async function upcomingSessions(userId: string, now: Date, take: number): Promise<SessionRow[]> {
  const rows = await getPrisma().trainingSession.findMany({
    where: { status: "SCHEDULED", startsAt: { gte: new Date(now.getTime() - DAY_MS) }, attendances: { some: { userId } } },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    take: 100,
    select: sessionSelect
  });
  // Una que ya empezó se queda hasta que acabe. Si nadie puso cuánto dura, hasta el fin del día.
  const endsAt = ({ startsAt, durationMin }: { startsAt: Date; durationMin: number | null }) =>
    durationMin ? new Date(startsAt.getTime() + durationMin * 60_000) : endOfLocalDay(startsAt);
  return rows.filter((row) => endsAt(row) > now).slice(0, take).map(sessionRow);
}
