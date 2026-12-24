/**
 * Los tres tableros. Cada uno contesta qué hay que atender hoy y cómo vamos: el del
 * instructor con lo suyo, el de administración con toda la operación y el del
 * superadministrador, además, con quién usa la plataforma y si todo está funcionando.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { AdminDashboard, Compliance, InstructorDashboard, SessionRow, SuperadminDashboard } from "../contract.js";
import type { AuthContext } from "./auth.js";
import { countAll, countBy, countsOf, toCompliance } from "./compliance.js";
import { attemptScope, dashboardSince, monthPoints, platformUsage, recentActivity } from "./dashboard-activity.js";
import { dashboardTasks, openReinforcements } from "./dashboard-tasks.js";
import { averageScoreBy } from "./person-progress.js";
import { clientRows, courseAdminRows, serviceRows } from "./rows.js";
import { enrollmentScope, serviceScope } from "./scope.js";
import { getSettings } from "./settings.js";
import { instructorRatings } from "./survey-results.js";
import { systemStatus } from "./system-status.js";
import { startOfLocalDay } from "./time.js";
import { topicPercent, topicsOf } from "./topics.js";
import { sessionScope } from "./training-sessions.js";
import { courseRef, courseSelect, personRef, personSelect, reinforcementRows, reinforcementSelect, sessionRow, sessionSelect } from "./views.js";

/** Lo que cabe de un vistazo. Lo demás está en su propia pantalla. */
const SHOWN = { services: 8, courses: 8, topics: 8, clients: 8, instructors: 10, reinforcements: 5, sessions: 5 };

/** Del que está peor al que está mejor. Al final, los que todavía no tienen a quién medir. */
const byCompliance = (a: { compliance: Compliance }, b: { compliance: Compliance }) =>
  (a.compliance.percent ?? 101) - (b.compliance.percent ?? 101) || b.compliance.assigned - a.compliance.assigned;

/** Lo asignado en cursos publicados. En uno retirado o archivado ya nadie puede acreditarse. */
async function complianceOf(where: Prisma.EnrollmentWhereInput, now: Date): Promise<AdminDashboard["compliance"]> {
  const [counts, settings] = await Promise.all([
    countAll({ AND: [where, { course: { status: "PUBLISHED" } }] }, now),
    getSettings()
  ]);
  const { people, overdue, reinforcement } = counts;
  return { ...toCompliance(counts, settings.light), people, overdue, reinforcement };
}

const servicesOf = async (where: Prisma.ServiceWhereInput, now: Date) =>
  (await serviceRows({ AND: [where, { status: "ACTIVE" }] }, now)).sort(byCompliance).slice(0, SHOWN.services);

const topicsSince = async (auth: AuthContext, now: Date) =>
  (await topicsOf({ AND: [attemptScope(auth), { submittedAt: { gte: dashboardSince(now) } }] })).slice(0, SHOWN.topics);

/** Las de hoy, aunque ya hayan empezado, y las que siguen. */
async function nextSessions(auth: AuthContext, now: Date): Promise<SessionRow[]> {
  const rows = await getPrisma().trainingSession.findMany({
    where: { AND: [sessionScope(auth), { status: "SCHEDULED", startsAt: { gte: startOfLocalDay(now) } }] },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    take: SHOWN.sessions,
    select: sessionSelect
  });
  return rows.map(sessionRow);
}

// ---------------------------------------------------------------------------
// Instructor
// ---------------------------------------------------------------------------

/** Lo suyo, también para un administrador que además imparte cursos. */
export async function instructorDashboard(staff: AuthContext, now: Date): Promise<InstructorDashboard> {
  const auth: AuthContext = { ...staff, roles: ["TEACHER"] };
  const [tasks, compliance, courses, services, reinforcements, sessions, topics, recent, ratings] = await Promise.all([
    dashboardTasks(auth, now),
    complianceOf(enrollmentScope(auth), now),
    courseAdminRows(auth, { where: { teacherId: auth.userId, status: { not: "ARCHIVED" } }, now, take: SHOWN.courses }),
    servicesOf(serviceScope(auth), now),
    pendingReinforcements(auth, now),
    nextSessions(auth, now),
    topicsSince(auth, now),
    recentActivity(auth),
    instructorRatings([auth.userId], { own: true })
  ]);
  return { tasks, compliance, courses, services, reinforcements, sessions, topics, recent, survey: ratings.get(auth.userId) ?? null };
}

/** Los que llevan más tiempo esperando. */
async function pendingReinforcements(auth: AuthContext, now: Date): Promise<InstructorDashboard["reinforcements"]> {
  if (!auth.permissions.has("TRAINING_RELEASE")) {
    return [];
  }
  const rows = await getPrisma().reinforcement.findMany({
    where: openReinforcements(auth),
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: SHOWN.reinforcements,
    select: reinforcementSelect
  });
  return reinforcementRows(rows, now);
}

// ---------------------------------------------------------------------------
// Administración
// ---------------------------------------------------------------------------

export async function adminDashboard(auth: AuthContext, now: Date): Promise<AdminDashboard> {
  const [tasks, compliance, months, services, courses, topics, sessions, recent] = await Promise.all([
    dashboardTasks(auth, now),
    complianceOf({}, now),
    monthPoints(now),
    servicesOf({}, now),
    courseResults(now),
    topicsSince(auth, now),
    nextSessions(auth, now),
    recentActivity(auth)
  ]);
  return { tasks, compliance, months, services, courses, topics, sessions, recent };
}

/** Los cursos publicados donde más se reprueba, en el mismo tiempo que enseña la gráfica por mes. */
async function courseResults(now: Date): Promise<AdminDashboard["courses"]> {
  const prisma = getPrisma();
  const published = { course: { status: "PUBLISHED" } } satisfies Prisma.EnrollmentWhereInput;
  const [courses, counts, scores, failed, settings] = await Promise.all([
    prisma.course.findMany({
      where: { status: "PUBLISHED" },
      orderBy: [{ title: "asc" }, { id: "asc" }],
      select: { ...courseSelect, quizzes: { select: { id: true } } }
    }),
    countBy("courseId", published, now),
    averageScoreBy("courseId", { AND: [published, { user: { status: { not: "DISABLED" } } }] }),
    prisma.quizAttempt.groupBy({
      by: ["quizId"],
      where: { status: "FAILED", preview: false, submittedAt: { gte: dashboardSince(now) } },
      _count: { _all: true }
    }),
    getSettings()
  ]);
  const failedIn = new Map(failed.map((row) => [row.quizId, row._count._all]));
  return courses
    .map((course) => ({
      course: courseRef(course),
      compliance: toCompliance(countsOf(counts, course.id), settings.light),
      averageScore: scores.get(course.id) ?? null,
      failed: course.quizzes.reduce((sum, quiz) => sum + (failedIn.get(quiz.id) ?? 0), 0)
    }))
    .sort((a, b) => b.failed - a.failed || byCompliance(a, b))
    .slice(0, SHOWN.courses);
}

// ---------------------------------------------------------------------------
// Superadministración
// ---------------------------------------------------------------------------

export async function superadminDashboard(auth: AuthContext, now: Date): Promise<SuperadminDashboard> {
  const working = { status: { not: "DISABLED" } } satisfies Prisma.UserWhereInput;
  const [board, clients, instructors, usage, status, admins, teachers] = await Promise.all([
    adminDashboard(auth, now),
    clientRows({ status: "ACTIVE" }, now),
    instructorResults(now),
    platformUsage(now),
    systemStatus(),
    getPrisma().user.count({ where: { ...working, roles: { some: { role: { in: ["ADMIN", "SUPERADMIN"] } } } } }),
    getPrisma().user.count({ where: { ...working, roles: { some: { role: "TEACHER" } } } })
  ]);
  return {
    ...board,
    people: { ...status.people, admins, instructors: teachers },
    clients: clients.sort(byCompliance).slice(0, SHOWN.clients),
    instructors,
    usage,
    status
  };
}

type InstructorNumbers = { teacherId: string; people: number };
type InstructorExams = { teacherId: string; passed: number; total: number };

/** Cómo le va a cada instructor. Primero, a quien se le juntan más refuerzos. */
async function instructorResults(now: Date): Promise<SuperadminDashboard["instructors"]> {
  const prisma = getPrisma();
  const [instructors, people, exams, open, ratings] = await Promise.all([
    prisma.user.findMany({
      where: { status: { not: "DISABLED" }, roles: { some: { role: "TEACHER" } } },
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      select: { ...personSelect, _count: { select: { authoredCourses: { where: { status: { not: "ARCHIVED" } } } } } }
    }),
    // Una persona con varios cursos del mismo instructor cuenta una vez.
    prisma.$queryRaw<InstructorNumbers[]>`
      SELECT course."teacherId", count(DISTINCT enrollment."userId")::int AS people
      FROM "Enrollment" enrollment
      JOIN "Course" course ON course.id = enrollment."courseId" AND course.status = 'PUBLISHED'
      JOIN "User" person ON person.id = enrollment."userId" AND person.status <> 'DISABLED'
      WHERE course."teacherId" IS NOT NULL AND enrollment.status <> 'SUSPENDED'
      GROUP BY 1`,
    prisma.$queryRaw<InstructorExams[]>`
      SELECT course."teacherId", count(*) FILTER (WHERE attempt.status = 'PASSED')::int AS passed, count(*)::int AS total
      FROM "QuizAttempt" attempt
      JOIN "Quiz" quiz ON quiz.id = attempt."quizId"
      JOIN "Course" course ON course.id = quiz."courseId"
      WHERE course."teacherId" IS NOT NULL AND attempt.status IN ('PASSED', 'FAILED') AND NOT attempt.preview
        AND attempt."submittedAt" >= ${dashboardSince(now)}
      GROUP BY 1`,
    prisma.reinforcement.groupBy({
      by: ["assigneeId"],
      where: { status: "PENDING", assigneeId: { not: null }, user: { status: { not: "DISABLED" } } },
      _count: { _all: true }
    }),
    instructorRatings()
  ]);
  const peopleOf = new Map(people.map((row) => [row.teacherId, row.people]));
  const examsOf = new Map(exams.map((row) => [row.teacherId, row]));
  const openOf = new Map(open.map((row) => [row.assigneeId, row._count._all]));
  return instructors
    .map(({ _count, ...person }) => {
      const taken = examsOf.get(person.id);
      return {
        instructor: personRef(person),
        courses: _count.authoredCourses,
        people: peopleOf.get(person.id) ?? 0,
        passRate: taken ? topicPercent(taken.passed, taken.total) : null,
        survey: ratings.get(person.id)?.average ?? null,
        openReinforcements: openOf.get(person.id) ?? 0
      };
    })
    .sort((a, b) => b.openReinforcements - a.openReinforcements || b.people - a.people)
    .slice(0, SHOWN.instructors);
}
