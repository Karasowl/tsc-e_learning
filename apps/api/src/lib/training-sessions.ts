/** Capacitación en sitio: quién ve cada sesión, su detalle y cómo se cambia de una petición a la vez. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { SessionDetail } from "../contract.js";
import { dueOnceTrained } from "./assignments.js";
import { can, isAdmin, type AuthContext } from "./auth.js";
import { takeTurn } from "./batches.js";
import type { Collaborator } from "./collaborators.js";
import { badRequest, conflict, notFound } from "./http.js";
import { transaction, type Db } from "./notify.js";
import { formatShortDate } from "./time.js";
import { trainingFactsSelect, trainingStatus } from "./training-status.js";
import { courseSelect, fileLinkOrNull, fileSelect, isoOrNull, personRef, personSelect, sessionRow, sessionSelect } from "./views.js";

/** La ven quien la imparte, el responsable del servicio y quien imparte el curso. */
export function sessionScope(auth: AuthContext): Prisma.TrainingSessionWhereInput {
  if (isAdmin(auth)) {
    return {};
  }
  return {
    OR: [
      { instructorId: auth.userId },
      { service: { managers: { some: { userId: auth.userId } } } },
      { course: { teacherId: auth.userId } }
    ]
  };
}

const NOT_FOUND = "No encontramos esa capacitación.";

type Standing = Pick<SessionDetail["attendances"][number], "training" | "dueIfAttends">;
const NO_COURSE: Standing = { training: null, dueIfAttends: null };

/** Cómo va cada quien con el curso de la sesión: con eso se sabe qué va a cambiar al cerrarla. */
async function standingOf(
  course: { id: string; requiresSession: boolean; defaultDueDays: number | null } | null,
  startsAt: Date,
  userIds: string[]
): Promise<Map<string, Standing>> {
  if (!course || userIds.length === 0) {
    return new Map();
  }
  const now = new Date();
  const trainedAt = startsAt > now ? now : startsAt;
  const rows = await getPrisma().enrollment.findMany({
    where: { courseId: course.id, userId: { in: userIds } },
    select: { ...trainingFactsSelect, userId: true, dueDays: true, completedAt: true }
  });
  const byUser = new Map(rows.map((row) => [row.userId, row]));
  return new Map(
    userIds.map((userId) => {
      const row = byUser.get(userId);
      return [
        userId,
        {
          training: row ? { status: trainingStatus(row, now), dueAt: isoOrNull(row.expiresAt) } : null,
          dueIfAttends: isoOrNull(dueOnceTrained(course, row, trainedAt, now))
        }
      ];
    })
  );
}

export async function sessionDetail(auth: AuthContext, id: string): Promise<SessionDetail> {
  const session = await getPrisma().trainingSession.findFirst({
    where: { AND: [{ id }, sessionScope(auth)] },
    select: {
      ...sessionSelect,
      course: { select: { ...courseSelect, requiresSession: true, defaultDueDays: true } },
      notes: true,
      evidenceAsset: { select: fileSelect },
      attendances: {
        orderBy: [{ user: { displayName: "asc" } }, { id: "asc" }],
        select: { attended: true, practiceOk: true, notes: true, user: { select: { ...personSelect, employeeCode: true } } }
      }
    }
  });
  if (!session) {
    throw notFound(NOT_FOUND);
  }
  const standing = await standingOf(session.course, session.startsAt, session.attendances.map((item) => item.user.id));
  return {
    ...sessionRow(session),
    notes: session.notes,
    evidence: fileLinkOrNull(session.evidenceAsset),
    attendances: session.attendances.map(({ user, ...mark }) => ({
      person: { ...personRef(user), employeeCode: user.employeeCode },
      ...mark,
      ...(standing.get(user.id) ?? NO_COURSE)
    })),
    canManage: can(auth, "TRAINING_RELEASE")
  };
}

/** Lo que hace falta para cambiarla y para anotar qué cambió. */
export const sessionData = {
  id: true,
  title: true,
  courseId: true,
  serviceId: true,
  instructorId: true,
  place: true,
  meetingUrl: true,
  startsAt: true,
  durationMin: true,
  capacity: true,
  topics: true,
  notes: true,
  evidenceAssetId: true,
  status: true,
  course: { select: { id: true, title: true, status: true, teacherId: true, requiresSession: true } },
  service: { select: { name: true } },
  instructor: { select: { displayName: true } },
  attendances: {
    orderBy: { user: { displayName: "asc" } },
    select: { userId: true, attended: true, practiceOk: true, notes: true, user: { select: { displayName: true } } }
  }
} satisfies Prisma.TrainingSessionSelect;
export type SessionData = Prisma.TrainingSessionGetPayload<{ select: typeof sessionData }>;

/** Lo que se anota en la bitácora. Null: no cambió nada. */
export type SessionChange = { summary: string; userIds: string[] } | null;

/** Cambia una sesión que le toca a quien lo pide. Espera su turno: dos a la vez no se enciman ni avisan doble. */
export function changeSession<Result>(
  auth: AuthContext,
  id: string,
  work: (tx: Db, session: SessionData) => Promise<Result>
): Promise<Result> {
  return transaction(async (tx) => {
    await takeTurn(tx);
    const session = await tx.trainingSession.findFirst({ where: { AND: [{ id }, sessionScope(auth)] }, select: sessionData });
    if (!session) {
      throw notFound(NOT_FOUND);
    }
    return work(tx, session);
  });
}

export function assertNotCancelled(session: SessionData): void {
  if (session.status === "CANCELLED") {
    throw conflict("Esta capacitación se canceló. Programa otra.", "SESSION_CANCELLED");
  }
}

/** Quien la imparte firma por los demás, así que no puede ser también uno de ellos. */
export function assertNotListed(instructorId: string | null, people: Collaborator[]): void {
  const teacher = people.find((person) => person.id === instructorId);
  if (teacher) {
    const message = `${teacher.displayName} imparte esta capacitación y no puede estar también en la lista. Quita su nombre o elige a otra persona para impartirla.`;
    throw badRequest(message, { userIds: message });
  }
}

/** Para la bitácora: "la capacitación Rondines del 23 dic 2026". */
export const sessionName = (session: Pick<SessionData, "title" | "startsAt">) =>
  `la capacitación ${session.title} del ${formatShortDate(session.startsAt)}`;
