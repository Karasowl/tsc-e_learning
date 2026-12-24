/** Capacitación en sitio: quién ve cada sesión, su detalle y cómo se cambia de una petición a la vez. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { SessionDetail } from "../contract.js";
import { can, isAdmin, type AuthContext } from "./auth.js";
import { takeTurn } from "./batches.js";
import { conflict, notFound } from "./http.js";
import { transaction, type Db } from "./notify.js";
import { formatShortDate } from "./time.js";
import { trainingFactsSelect, trainingStatus } from "./training-status.js";
import { fileLinkOrNull, fileSelect, isoOrNull, personRef, personSelect, sessionRow, sessionSelect } from "./views.js";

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

type Training = SessionDetail["attendances"][number]["training"];

/** Cómo va cada quien con el curso de la sesión: con eso se sabe qué va a cambiar al cerrarla. */
async function trainingOf(courseId: string | undefined, userIds: string[]): Promise<Map<string, Training>> {
  if (!courseId || userIds.length === 0) {
    return new Map();
  }
  const now = new Date();
  const rows = await getPrisma().enrollment.findMany({
    where: { courseId, userId: { in: userIds } },
    select: { ...trainingFactsSelect, userId: true }
  });
  return new Map(rows.map((row) => [row.userId, { status: trainingStatus(row, now), dueAt: isoOrNull(row.expiresAt) }]));
}

export async function sessionDetail(auth: AuthContext, id: string): Promise<SessionDetail> {
  const session = await getPrisma().trainingSession.findFirst({
    where: { AND: [{ id }, sessionScope(auth)] },
    select: {
      ...sessionSelect,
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
  const training = await trainingOf(session.course?.id, session.attendances.map((item) => item.user.id));
  return {
    ...sessionRow(session),
    notes: session.notes,
    evidence: fileLinkOrNull(session.evidenceAsset),
    attendances: session.attendances.map(({ user, ...mark }) => ({
      person: { ...personRef(user), employeeCode: user.employeeCode },
      ...mark,
      training: training.get(user.id) ?? null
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

/** Para la bitácora: "la capacitación Rondines del 23 dic 2026". */
export const sessionName = (session: Pick<SessionData, "title" | "startsAt">) =>
  `la capacitación ${session.title} del ${formatShortDate(session.startsAt)}`;
