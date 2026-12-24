/**
 * Seguimiento: quién está por reforzar o fuera de plazo, qué se va a hacer y cuándo, y cuántos
 * siguen en curso a tiempo. Al cliente nunca se le presenta como un señalamiento, sino como un plan.
 */
import { getPrisma } from "@tsc-capacita/db";
import type { ClientReportData, TrainingStatus } from "../contract.js";
import { groupBy, type ReportFacts, type ReportPair } from "./client-report-facts.js";
import { plural } from "./text.js";
import { localDayKey, startOfLocalDay } from "./time.js";
import { isAccredited, isOverdue, trainingStatus, type TrainingFacts } from "./training-status.js";
import { isoOrNull } from "./views.js";

const ON_TIME: TrainingStatus[] = ["NOT_STARTED", "IN_PROGRESS", "WAITING_SESSION"];

type Case = { pair: ReportPair; situation: string; plan: string; date: Date | null };

const earliest = (dates: Date[]): Date | null =>
  dates.reduce<Date | null>((first, date) => (first && first <= date ? first : date), null);

/**
 * Los casos que ya existían al terminar el periodo y hoy siguen abiertos, con el plan de
 * hoy. Lo que se resolvió desde entonces ya no necesita plan, y quien salió del servicio
 * tampoco lo tiene. En `onTime`, lo que sigue abierto sin ser un caso.
 */
async function openCases({ pairs, cutoff }: ReportFacts, now: Date): Promise<{ cases: Case[]; onTime: ReportPair[] }> {
  const prisma = getPrisma();
  const open = pairs.flatMap((pair): Array<{ pair: ReportPair; enrollment: TrainingFacts }> => {
    const { person, accredited, enrollment } = pair;
    const stillThere = person.stays.some((stay) => stay.endedAt === null);
    return stillThere && !accredited && enrollment && enrollment.status !== "SUSPENDED" && !isAccredited(enrollment, now)
      ? [{ pair, enrollment }]
      : [];
  });
  if (open.length === 0) {
    return { cases: [], onTime: [] };
  }
  const userId = { in: open.map(({ pair }) => pair.person.id) };
  const courseId = { in: open.map(({ pair }) => pair.course.id) };
  const [reinforcements, places] = await Promise.all([
    prisma.reinforcement.findMany({
      where: { userId, courseId, status: "PENDING", createdAt: { lte: cutoff } },
      select: { userId: true, courseId: true, scheduledFor: true }
    }),
    prisma.trainingAttendance.findMany({
      where: { userId, session: { status: "SCHEDULED", startsAt: { gte: now }, courseId } },
      select: { userId: true, session: { select: { courseId: true, startsAt: true } } }
    })
  ]);
  const reinforcementsOf = groupBy(reinforcements, (item) => `${item.userId}:${item.courseId}`);
  const sessionsOf = groupBy(places, (item) => `${item.userId}:${item.session.courseId}`);
  const today = startOfLocalDay(now);

  const cases = open.flatMap(({ pair, enrollment }): Case[] => {
    const key = `${pair.person.id}:${pair.course.id}`;
    const mine = reinforcementsOf.get(key);
    const { expiresAt } = enrollment;
    if (!mine && !(isOverdue(enrollment, now) && (expiresAt === null || expiresAt < cutoff))) {
      return [];
    }
    const situation = mine ? "Por reforzar" : "Fuera de plazo";
    const reinforcement = earliest((mine ?? []).flatMap(({ scheduledFor }) => (scheduledFor && scheduledFor >= today ? [scheduledFor] : [])));
    if (reinforcement) {
      return [{ pair, situation, plan: "Refuerzo programado", date: reinforcement }];
    }
    const session = earliest((sessionsOf.get(key) ?? []).map((item) => item.session.startsAt));
    if (session) {
      return [{ pair, situation, plan: "Capacitación en sitio programada", date: session }];
    }
    // Un plazo que ya pasó no es un plan: se dice que falta programarlo.
    return expiresAt && expiresAt >= now
      ? [{ pair, situation, plan: "Refuerzo y nuevo examen dentro de su plazo", date: expiresAt }]
      : [{ pair, situation, plan: "Por programar", date: null }];
  });
  return { cases, onTime: open.flatMap(({ pair, enrollment }) => (ON_TIME.includes(trainingStatus(enrollment, now)) ? [pair] : [])) };
}

export async function followUps(facts: ReportFacts, withNames: boolean, now: Date): Promise<NonNullable<ClientReportData["pending"]>> {
  const { cases, onTime } = await openCases(facts, now);
  cases.sort(
    (a, b) =>
      (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity) ||
      a.pair.person.name.localeCompare(b.pair.person.name, "es") ||
      a.pair.course.title.localeCompare(b.pair.course.title, "es")
  );
  // Solo números: los casos iguales se juntan en un renglón que dice cuántos son.
  const groups = withNames
    ? cases.map((item) => [item])
    : [
        ...groupBy(cases, ({ pair, situation, plan, date }) =>
          JSON.stringify([pair.course.id, situation, plan, date && localDayKey(date)])
        ).values()
      ];
  const peopleIn = (pairs: ReportPair[]) => new Set(pairs.map((pair) => pair.person.id)).size;
  return {
    count: peopleIn(cases.map((item) => item.pair)),
    ...(onTime.length > 0 ? { onTime: { people: peopleIn(onTime), courses: onTime.length } } : {}),
    items: groups.map((group) => {
      const { pair, situation, plan, date } = group[0]!;
      return {
        name: withNames ? pair.person.name : null,
        courseTitle: pair.course.title,
        situation: withNames ? situation : `${plural(group.length, "colaborador", "colaboradores")} ${situation.toLowerCase()}`,
        plan,
        date: isoOrNull(date)
      };
    })
  };
}
