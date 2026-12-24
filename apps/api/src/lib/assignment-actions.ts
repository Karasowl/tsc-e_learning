/**
 * Lo que se le hace a varias asignaciones a la vez. Cada acción dice a cuáles les cambió algo:
 * las demás se cuentan aparte, para que nadie crea que se movió algo que se quedó igual.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { AssignmentAction } from "../contract.js";
import { applyAssignments, pauseEnrollments, registerTraining, renewEnrollment } from "./assignments.js";
import type { AuthContext } from "./auth.js";
import { inBatches } from "./batches.js";
import { coursesAssigned } from "./events.js";
import { trainerFor } from "./give-training.js";
import { notify, type Db } from "./notify.js";
import { enrollmentScope } from "./scope.js";
import { listText } from "./text.js";
import { endOfLocalDay, formatLongDate, localDayKey } from "./time.js";
import { isOverdue } from "./training-status.js";

/** Personas por transacción. Lo de una persona va junto, para que reciba un solo aviso. */
const PEOPLE_PER_BATCH = 60;

const targetSelect = {
  id: true,
  status: true,
  dueDays: true,
  expiresAt: true,
  trainedAt: true,
  completedAt: true,
  reinforcementPending: true,
  user: { select: { id: true, displayName: true, status: true } },
  course: { select: { id: true, title: true, status: true, teacherId: true, requiresSession: true } }
} satisfies Prisma.EnrollmentSelect;
/** Una asignación, como estaba antes del cambio. */
export type Target = Prisma.EnrollmentGetPayload<{ select: typeof targetSelect }>;

export type ActionInput = {
  auth: AuthContext;
  /** EXTEND: la fecha nueva, siempre. RENEW: sin indicar vale el plazo del curso, y null es sin fecha límite. */
  dueAt: Date | null | undefined;
  /** MARK_TRAINED: cuándo tomaron la capacitación. */
  trainedAt: Date;
  reason: string | null;
  now: Date;
};
/** `paused` es solo de REMOVE: lo que ya tenía historia y por eso no se borró. */
export type Outcome = { done: Target[]; paused: Target[] };

const idsOf = (rows: Target[]) => rows.map((row) => row.id);
const isOpen = (row: Target) => row.status === "ACTIVE" || row.status === "EXPIRED";
/** La persona sigue en la empresa y el curso se sigue dando. */
const isCurrent = (row: Target) => row.user.status !== "DISABLED" && row.course.status === "PUBLISHED";

/** Hace la acción con las que le tocan a quien la pide. */
export async function runAction(action: AssignmentAction, wanted: string[], input: ActionInput): Promise<Outcome> {
  const mine = await getPrisma().enrollment.findMany({
    where: { AND: [{ id: { in: wanted } }, enrollmentScope(input.auth)] },
    select: { id: true, userId: true }
  });
  const people = [...groupBy(mine, (row) => row.userId).values()];
  const outcomes = await inBatches(people, PEOPLE_PER_BATCH, async (tx, batch) => {
    const ids = batch.flat().map((row) => row.id);
    // Se apartan antes de leerlas: quien está terminando su curso en este momento acaba primero.
    await tx.$queryRaw`SELECT id FROM "Enrollment" WHERE id = ANY(${ids}::text[]) ORDER BY id FOR UPDATE`;
    return ACTIONS[action](tx, await targets(tx, ids), input);
  });
  return { done: outcomes.flatMap((item) => item.done), paused: outcomes.flatMap((item) => item.paused) };
}

const targets = (tx: Db, ids: string[]) =>
  tx.enrollment.findMany({
    where: { id: { in: ids } },
    orderBy: [{ user: { displayName: "asc" } }, { course: { title: "asc" } }, { id: "asc" }],
    select: targetSelect
  });

const ACTIONS: Record<AssignmentAction, (tx: Db, rows: Target[], input: ActionInput) => Promise<Outcome>> = {
  /** Lo vencido se vuelve a abrir. Lo acreditado y lo que está en pausa no tiene plazo que alargar. */
  async EXTEND(tx, rows, { dueAt }) {
    const expiresAt = endOfLocalDay(dueAt!);
    const done = rows.filter((row) => isOpen(row) && row.expiresAt?.getTime() !== expiresAt.getTime());
    await tx.enrollment.updateMany({
      where: { id: { in: idsOf(done) } },
      data: { status: "ACTIVE", expiresAt, dueDays: null }
    });
    return { done, paused: [] };
  },

  async PAUSE(tx, rows, { now }) {
    const done = rows.filter(isOpen);
    await pauseEnrollments(tx, { enrollmentIds: idsOf(done), reason: "MANUAL", now });
    return { done, paused: [] };
  },

  async RESUME(tx, rows, { auth, now }) {
    const suspended = rows.filter((row) => row.status === "SUSPENDED");
    // Lo que ya había terminado regresa terminado, sin volver a empezar.
    const finished = suspended.filter((row) => row.completedAt !== null);
    await tx.enrollment.updateMany({ where: { id: { in: idsOf(finished) } }, data: { status: "COMPLETED", pauseReason: null } });
    const open = suspended.filter((row) => row.completedAt === null && isCurrent(row));
    await applyAssignments(
      tx,
      open.map((row) => ({ userId: row.user.id, courseId: row.course.id, ...dueAfterPause(row, now) })),
      { assignedById: auth.userId, now }
    );
    return { done: [...finished, ...open], paused: [] };
  },

  async REMOVE(tx, rows, { now }) {
    const history = await withHistory(tx, idsOf(rows));
    const done = rows.filter((row) => !history.has(row.id));
    const paused = rows.filter((row) => history.has(row.id) && isOpen(row));
    await tx.enrollment.deleteMany({ where: { id: { in: idsOf(done) } } });
    await pauseEnrollments(tx, { enrollmentIds: idsOf(paused), reason: "MANUAL", now });
    return { done, paused };
  },

  async RENEW(tx, rows, { auth, dueAt, reason, now }) {
    const done = rows.filter((row) => row.status === "COMPLETED" && isCurrent(row));
    for (const row of done) {
      await renewEnrollment(tx, {
        enrollmentId: row.id,
        reason: reason ?? "Se pidió renovar la capacitación",
        closedById: auth.userId,
        dueDays: dueAt === null ? null : undefined,
        dueAt: dueAt ?? undefined,
        now
      });
    }
    const renewed = await targets(tx, idsOf(done));
    const newsOf = (mine: Target[]) => mine.map(({ course, expiresAt }) => ({ id: course.id, title: course.title, dueAt: expiresAt }));
    for (const { userIds, news } of sameNews(renewed, newsOf)) {
      await coursesAssigned(tx, { userIds, courses: news, now });
    }
    return { done, paused: [] };
  },

  /** Quien espera refuerzo no puede avanzar solo, así que no se le recuerda. */
  async REMIND(tx, rows, { now }) {
    const open = rows.filter((row) => isOpen(row) && isCurrent(row) && !row.reinforcementPending);
    // La clave lleva el día: repetirlo hoy no vuelve a avisar de lo mismo.
    const keyOf = (row: Target) => `recordatorio:${row.id}:${localDayKey(now)}`;
    const fresh = await tx.reminderLog.createManyAndReturn({
      data: open.map((row) => ({ key: keyOf(row) })),
      skipDuplicates: true
    });
    const keys = new Set(fresh.map((item) => item.key));
    const done = open.filter((row) => keys.has(keyOf(row)));
    for (const { userIds, news } of sameNews(done, (mine) => reminderText(mine, now))) {
      await notify(tx, { userIds, kind: "DEADLINE", ...news, push: true, now });
    }
    return { done, paused: [] };
  },

  async MARK_TRAINED(tx, rows, { auth, trainedAt, now }) {
    const day = localDayKey(trainedAt);
    const done = rows.filter(
      (row) => isOpen(row) && row.user.status !== "DISABLED" && (!row.trainedAt || localDayKey(row.trainedAt) !== day)
    );
    for (const mine of groupBy(done, (row) => row.course.id).values()) {
      const { course } = mine[0]!;
      const userIds = mine.map((row) => row.user.id);
      await registerTraining(tx, { userIds, courseId: course.id, trainedAt, trainedById: trainerFor(auth, course), now });
    }
    return { done, paused: [] };
  }
};

/** Al quitar la pausa conserva su fecha límite. Si ya pasó, sus días corren desde hoy. */
function dueAfterPause(row: Target, now: Date): { dueAt?: Date; dueDays?: number | null } {
  if (row.expiresAt && row.expiresAt > now) {
    return { dueAt: row.expiresAt };
  }
  if (row.dueDays !== null) {
    return { dueDays: row.dueDays };
  }
  // Tenía una fecha exacta y ya pasó: valen los días del curso.
  return row.expiresAt ? {} : { dueDays: null };
}

/** Las que ya tienen historia: clases abiertas, intentos, constancia, otra vuelta o capacitación tomada. */
async function withHistory(tx: Db, ids: string[]): Promise<Set<string>> {
  const found = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT mine.id FROM "Enrollment" AS mine
    WHERE mine.id = ANY(${ids}::text[]) AND (
      mine.status = 'COMPLETED' OR mine.cycle > 1 OR mine."completedAt" IS NOT NULL
      OR mine."accreditedAt" IS NOT NULL OR mine."trainedAt" IS NOT NULL OR mine."lastActivityAt" IS NOT NULL
      OR EXISTS (
        SELECT 1 FROM "LessonProgress" AS seen JOIN "Lesson" AS lesson ON lesson.id = seen."lessonId"
        WHERE seen."userId" = mine."userId" AND lesson."courseId" = mine."courseId")
      OR EXISTS (
        SELECT 1 FROM "QuizAttempt" AS attempt JOIN "Quiz" AS quiz ON quiz.id = attempt."quizId"
        WHERE attempt."userId" = mine."userId" AND quiz."courseId" = mine."courseId" AND NOT attempt.preview)
      OR EXISTS (
        SELECT 1 FROM "Certificate" AS paper
        WHERE paper."userId" = mine."userId" AND paper."courseId" = mine."courseId")
    )`;
  return new Set(found.map((row) => row.id));
}

function reminderText(rows: Target[], now: Date): { title: string; body: string; href: string } {
  const [first] = rows;
  if (rows.length > 1) {
    return {
      title: `Te faltan ${rows.length} cursos por terminar`,
      body: `${listText(rows.map((row) => row.course.title), 4)}.`,
      href: "/cursos"
    };
  }
  const { course, expiresAt, trainedAt } = first!;
  let body = expiresAt ? `Tienes hasta el ${formatLongDate(expiresAt)}.` : "Termínalo en cuanto puedas.";
  if (isOverdue(first!, now)) {
    body = "Se te pasó la fecha, pero todavía lo puedes terminar. Hazlo cuanto antes.";
  } else if (course.requiresSession && !trainedAt) {
    body = "Ve avanzando con las clases. El examen se abre cuando tomes la capacitación en sitio.";
  }
  return { title: `Te falta terminar ${course.title}`, body, href: `/cursos/${course.id}` };
}

/** Junta a quienes se les dice lo mismo, para avisarles de una vez. */
function sameNews<News>(rows: Target[], newsOf: (mine: Target[]) => News): Array<{ userIds: string[]; news: News }> {
  const people = [...groupBy(rows, (row) => row.user.id)].map(([userId, mine]) => ({ userId, news: newsOf(mine) }));
  return [...groupBy(people, (person) => JSON.stringify(person.news)).values()].map((group) => ({
    userIds: group.map((person) => person.userId),
    news: group[0]!.news
  }));
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) {
      group.push(item);
    } else {
      groups.set(keyOf(item), [item]);
    }
  }
  return groups;
}
