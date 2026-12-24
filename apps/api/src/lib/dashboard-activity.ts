/** Lo que ha pasado: lo último, cada mes y cuánta gente usa la plataforma. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { ActivityItem, MonthPoint, SuperadminDashboard } from "../contract.js";
import { can, isAdmin, type AuthContext } from "./auth.js";
import { certificateScope } from "./certificate-queries.js";
import { REINFORCEMENT_METHODS } from "./reinforcement.js";
import { enrollmentScope, reinforcementScope } from "./scope.js";
import { percentText } from "./text.js";
import { TIME_ZONE, fromLocal, localDayKey, localParts } from "./time.js";
import { iso, numberOrNull } from "./views.js";

const DAY_MS = 86_400_000;

/** Meses que enseñan las gráficas y los promedios, con el que está corriendo. */
const MONTHS = 6;
const RECENT_SHOWN = 10;

/** El primer instante de cada uno de esos meses en México, del más viejo al de hoy. */
function monthStarts(now: Date): Date[] {
  const { year, month } = localParts(now);
  return Array.from({ length: MONTHS }, (_, index) => fromLocal(year, month - (MONTHS - 1 - index), 1));
}

/** Desde cuándo cuentan los exámenes en el tablero. */
export const dashboardSince = (now: Date): Date => monthStarts(now)[0]!;

/** Exámenes de sus cursos y de la gente de sus servicios, igual que `enrollmentScope`. */
export function attemptScope(auth: AuthContext): Prisma.QuizAttemptWhereInput {
  if (isAdmin(auth)) {
    return {};
  }
  return {
    OR: [
      { quiz: { course: { teacherId: auth.userId } } },
      { user: { serviceAssignments: { some: { endedAt: null, service: { managers: { some: { userId: auth.userId } } } } } } }
    ]
  };
}

/**
 * Acreditaciones, exámenes reprobados y a cuántas personas corresponden. Cuentan también las
 * vueltas anteriores de quien ya renovó y la gente que ya no trabaja aquí: eso ya pasó.
 */
export async function monthPoints(now: Date): Promise<MonthPoint[]> {
  const since = dashboardSince(now);
  const rows = await getPrisma().$queryRaw<MonthPoint[]>`
    SELECT to_char((at AT TIME ZONE 'UTC') AT TIME ZONE ${TIME_ZONE}, 'YYYY-MM') AS month,
      count(*) FILTER (WHERE passed)::int AS accredited,
      count(*) FILTER (WHERE NOT passed)::int AS failed,
      count(DISTINCT "userId")::int AS people
    FROM (
      SELECT "userId", "completedAt" AS at, true AS passed FROM "Enrollment" WHERE "completedAt" >= ${since}
      UNION ALL
      SELECT "userId", "completedAt", true FROM "EnrollmentCycle" WHERE "completedAt" >= ${since}
      UNION ALL
      SELECT "userId", "submittedAt", false FROM "QuizAttempt"
      WHERE status = 'FAILED' AND NOT preview AND "submittedAt" >= ${since}
    ) facts
    GROUP BY 1`;
  const byMonth = new Map(rows.map((row) => [row.month, row]));
  return monthStarts(now).map((start) => {
    const month = localDayKey(start).slice(0, 7);
    return byMonth.get(month) ?? { month, accredited: 0, failed: 0, people: 0 };
  });
}

/** De las cuentas activas, cuántas entraron, estudiaron, presentaron un examen o cambiaron algo. */
export async function platformUsage(now: Date): Promise<SuperadminDashboard["usage"]> {
  const prisma = getPrisma();
  const week = new Date(now.getTime() - 7 * DAY_MS);
  const month = new Date(now.getTime() - 30 * DAY_MS);
  const [[active], attemptsWeek, certificatesMonth] = await Promise.all([
    prisma.$queryRaw<Array<{ week: number; month: number }>>`
      SELECT count(DISTINCT seen."userId") FILTER (WHERE seen.at >= ${week})::int AS week, count(DISTINCT seen."userId")::int AS month
      FROM (
        SELECT id AS "userId", "lastLoginAt" AS at FROM "User" WHERE "lastLoginAt" >= ${month}
        UNION ALL
        SELECT "userId", "lastSeenAt" FROM "LessonProgress" WHERE "lastSeenAt" >= ${month}
        UNION ALL
        SELECT "userId", "startedAt" FROM "QuizAttempt" WHERE "startedAt" >= ${month}
        UNION ALL
        SELECT "actorId", "createdAt" FROM "AuditEvent" WHERE "createdAt" >= ${month}
      ) seen
      JOIN "User" person ON person.id = seen."userId" AND person.status = 'ACTIVE'`,
    prisma.quizAttempt.count({ where: { status: { in: ["PASSED", "FAILED"] }, preview: false, submittedAt: { gte: week } } }),
    prisma.certificate.count({ where: { status: "ISSUED", issuedAt: { gte: month } } })
  ]);
  return { activeWeek: active?.week ?? 0, activeMonth: active?.month ?? 0, attemptsWeek, certificatesMonth };
}

// ---------------------------------------------------------------------------
// Lo último que pasó
// ---------------------------------------------------------------------------

/** La base guarda la manera de reforzar como texto suelto. */
const METHOD_LABEL: Record<string, string | undefined> = REINFORCEMENT_METHODS;

const who = { select: { id: true, displayName: true } } satisfies Prisma.UserDefaultArgs;
const what = { select: { id: true, title: true } } satisfies Prisma.CourseDefaultArgs;

/**
 * Acreditados, reprobados, refuerzos atendidos y constancias que alguien emitió a mano. La
 * constancia que sale sola al acreditar va en el mismo renglón, para no contar dos veces lo mismo.
 */
export async function recentActivity(auth: AuthContext): Promise<ActivityItem[]> {
  if (!can(auth, "PEOPLE_VIEW")) {
    return [];
  }
  const prisma = getPrisma();
  const take = RECENT_SHOWN;
  const [accredited, failed, released, issued] = await Promise.all([
    prisma.enrollment.findMany({
      where: { AND: [enrollmentScope(auth), { completedAt: { not: null } }] },
      orderBy: [{ completedAt: "desc" }, { id: "desc" }],
      take,
      select: { id: true, completedAt: true, scorePercent: true, user: who, course: what }
    }),
    prisma.quizAttempt.findMany({
      where: { AND: [attemptScope(auth), { status: "FAILED", preview: false, submittedAt: { not: null } }] },
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      take,
      select: {
        id: true,
        submittedAt: true,
        scorePercent: true,
        passingPercent: true,
        user: who,
        quiz: { select: { course: what } },
        reinforcement: { select: { id: true } }
      }
    }),
    prisma.reinforcement.findMany({
      where: { AND: [reinforcementScope(auth), { status: "RELEASED", resolvedAt: { not: null } }] },
      orderBy: [{ resolvedAt: "desc" }, { id: "desc" }],
      take,
      select: { id: true, resolvedAt: true, method: true, user: who, course: what, resolvedBy: { select: { displayName: true } } }
    }),
    prisma.certificate.findMany({
      where: { AND: [certificateScope(auth), { status: "ISSUED", issuedById: { not: null } }] },
      orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
      take,
      select: { id: true, issuedAt: true, folio: true, user: who, course: what }
    })
  ]);
  // La automática sale en el mismo instante en que la persona acredita.
  const automatic = await prisma.certificate.findMany({
    where: {
      status: "ISSUED",
      issuedById: null,
      userId: { in: accredited.map((row) => row.user.id) },
      issuedAt: { in: accredited.map((row) => row.completedAt!) }
    },
    select: { userId: true, courseId: true }
  });
  const withPaper = new Set(automatic.map((row) => `${row.userId}:${row.courseId}`));

  const canOpenPeople = can(auth, "PEOPLE_VIEW");
  const person = (id: string) => (canOpenPeople ? `/gestion/personas/${id}` : null);
  const reinforcement = (id: string | undefined, userId: string) =>
    id && can(auth, "TRAINING_RELEASE") ? `/gestion/refuerzos/${id}` : person(userId);

  const items: ActivityItem[] = [
    ...accredited.map(({ id, completedAt, scorePercent, user, course }) => {
      const details = [
        ...(scorePercent === null ? [] : [`sacó ${percentText(Number(scorePercent))}`]),
        ...(withPaper.has(`${user.id}:${course.id}`) ? ["ya tiene su constancia"] : [])
      ].join(" y ");
      return {
        id: `accredited-${id}`,
        date: iso(completedAt!),
        title: `${user.displayName} acreditó "${course.title}"`,
        detail: capitalized(details),
        href: person(user.id),
        tone: "GREEN" as const
      };
    }),
    ...failed.map(({ id, submittedAt, user, quiz, ...attempt }) => {
      const score = numberOrNull(attempt.scorePercent);
      const passing = numberOrNull(attempt.passingPercent);
      return {
        id: `failed-${id}`,
        date: iso(submittedAt!),
        title: `${user.displayName} reprobó "${quiz.course.title}"`,
        detail: score === null ? null : `Sacó ${percentText(score)}${passing === null ? "" : ` y el mínimo es ${percentText(passing)}`}`,
        href: reinforcement(attempt.reinforcement?.id, user.id),
        tone: "RED" as const
      };
    }),
    ...released.map(({ id, resolvedAt, method, user, course, resolvedBy }) => ({
      id: `released-${id}`,
      date: iso(resolvedAt!),
      title: resolvedBy ? `${resolvedBy.displayName} reforzó a ${user.displayName}` : `Se reforzó a ${user.displayName}`,
      detail: [course.title, METHOD_LABEL[method ?? ""]?.toLowerCase()].filter(Boolean).join(", "),
      href: reinforcement(id, user.id),
      tone: "INFO" as const
    })),
    ...issued.map(({ id, issuedAt, folio, user, course }) => ({
      id: `certificate-${id}`,
      date: iso(issuedAt),
      title: `Se emitió la constancia de ${user.displayName}`,
      detail: `${course.title}, folio ${folio}`,
      href: canOpenPeople ? `/constancias/${id}` : null,
      tone: "INFO" as const
    }))
  ];
  return items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id)).slice(0, RECENT_SHOWN);
}

/** Con mayúscula al principio. Null si no hay nada que decir. */
const capitalized = (text: string): string | null => (text ? text[0]!.toUpperCase() + text.slice(1) : null);
