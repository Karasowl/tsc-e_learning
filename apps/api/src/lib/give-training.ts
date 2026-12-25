/** Dejar registrada una capacitación en sitio, y asignar el curso a quien no lo tenía. */
import { applyAssignments, registerTraining, type AssignmentResult } from "./assignments.js";
import { isAdmin, type AuthContext } from "./auth.js";
import type { Db } from "./notify.js";

/**
 * A nombre de quién queda cuando no hay una sesión que lo diga. Firma la constancia, y quien
 * administra casi siempre solo captura: en ese caso va quien imparte el curso.
 */
export function trainerFor(auth: AuthContext, course: { teacherId: string | null }): string {
  return isAdmin(auth) ? (course.teacherId ?? auth.userId) : auth.userId;
}

export type TrainedResult = AssignmentResult & {
  /** Ya tenían el curso abierto y ahora consta que tomaron la capacitación. */
  trained: number;
};

/** A quien ya acreditó y sigue vigente no se le mueve nada. */
export async function giveTraining(
  tx: Db,
  input: {
    userIds: string[];
    courses: Array<{ id: string; trainedById: string }>;
    trainedAt: Date;
    dueDays?: number | null | undefined;
    dueAt?: Date | undefined;
    /** Consta que asistió, y eso no le pide el curso a quien lo adelanta por su cuenta. */
    attended?: boolean;
    actorId: string;
    now: Date;
  }
): Promise<TrainedResult> {
  const { userIds, courses, trainedAt, dueDays, dueAt, attended, actorId, now } = input;
  const result = await applyAssignments(
    tx,
    courses.flatMap(({ id, trainedById }) => userIds.map((userId) => ({ userId, courseId: id, trainedById, dueDays, dueAt, resume: attended }))),
    { assignedById: actorId, trainedAt, now }
  );
  // Falta quien ya lo tenía abierto.
  let trained = 0;
  for (const { id: courseId, trainedById } of courses) {
    const open = await tx.enrollment.findMany({
      where: {
        courseId,
        userId: { in: userIds },
        status: { in: ["ACTIVE", "EXPIRED"] },
        OR: [{ trainedAt: null }, { trainedAt: { lt: trainedAt } }]
      },
      select: { userId: true }
    });
    await registerTraining(tx, { userIds: open.map((item) => item.userId), courseId, trainedAt, trainedById, now });
    trained += open.length;
  }
  return { ...result, trained };
}
