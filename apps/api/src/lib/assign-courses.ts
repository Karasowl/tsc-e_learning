/** Asignar cursos a mucha gente de una vez, y qué se le cuenta a quien los asignó. */
import { getPrisma } from "@tsc-capacita/db";
import { applyAssignments } from "./assignments.js";
import { granted, inBatches } from "./batches.js";
import { giveTraining, type TrainedResult } from "./give-training.js";
import { listText, plural } from "./text.js";
import { trainingStatusWhere } from "./training-status.js";

/** Asignaciones por transacción. Entre más cursos, menos personas en cada parte. */
const PAIRS_PER_BATCH = 600;

type AssignOrder = {
  userIds: string[];
  courses: Array<{ id: string; trainedById: string }>;
  dueDays?: number | null | undefined;
  dueAt?: Date | undefined;
  /** Ya tomaron la capacitación en sitio ese día. */
  trainedAt: Date | null;
  actorId: string;
  now: Date;
};

export async function assignCourses(order: AssignOrder): Promise<TrainedResult> {
  const { courses, dueDays, dueAt, trainedAt, actorId, now } = order;
  const size = Math.max(1, Math.floor(PAIRS_PER_BATCH / courses.length));
  const parts = await inBatches(order.userIds, size, async (tx, userIds): Promise<TrainedResult> => {
    if (trainedAt) {
      return giveTraining(tx, { userIds, courses, trainedAt, dueDays, dueAt, actorId, now });
    }
    const requests = courses.flatMap((course) => userIds.map((userId) => ({ userId, courseId: course.id, dueDays, dueAt })));
    return { ...(await applyAssignments(tx, requests, { assignedById: actorId, now })), trained: 0 };
  });
  return parts.reduce((total, part) => ({
    created: total.created + part.created,
    resumed: total.resumed + part.resumed,
    renewed: total.renewed + part.renewed,
    already: total.already + part.already,
    unpublished: part.unpublished,
    trained: total.trained + part.trained
  }));
}

/**
 * A cuántas de estas personas les llega algo nuevo. No le llega nada a quien ya tiene todos los
 * cursos abiertos o al día, que es a quien `applyAssignments` deja como está.
 */
export async function countReceivers(userIds: string[], courseIds: string[], now: Date): Promise<number> {
  if (courseIds.length === 0) {
    return 0;
  }
  const settled = await getPrisma().enrollment.groupBy({
    by: ["userId"],
    where: {
      userId: { in: userIds },
      courseId: { in: courseIds },
      OR: [{ status: { in: ["ACTIVE", "EXPIRED"] } }, trainingStatusWhere("COMPLETED", now)]
    },
    _count: { _all: true }
  });
  return userIds.length - settled.filter((item) => item._count._all === courseIds.length).length;
}

/**
 * Lo que lee quien asignó: a cuántas personas, cuántas ya lo tenían y qué cursos no salieron.
 * `people` y `published` son los nombres de las personas y de los cursos que sí se asignaron.
 */
export function assignMessage(input: { people: string[]; published: string[]; result: TrainedResult }): string {
  const { people, published, result } = input;
  const given = granted(result);
  const one = people.length === 1;
  const parts: string[] = [];
  if (published.length === 1) {
    if (given > 0) {
      parts.push(`${published[0]} quedó asignado a ${one ? people[0] : plural(given, "persona", "personas")}.`);
      parts.push(...(result.already > 0 ? [`${plural(result.already, "persona ya lo tenía", "personas ya lo tenían")}.`] : []));
    } else {
      parts.push(one ? `${people[0]} ya tenía ${published[0]}.` : `Las ${people.length} personas ya tenían ${published[0]}.`);
    }
  } else if (published.length > 1) {
    const who = one ? people[0] : `${people.length} personas`;
    if (given > 0 && one) {
      parts.push(`${plural(given, "curso asignado", "cursos asignados")} a ${who}.`);
      parts.push(...(result.already > 0 ? [`${plural(result.already, "ya lo tenía", "ya los tenía")}.`] : []));
    } else if (given > 0) {
      parts.push(`${plural(given, "asignación nueva", "asignaciones nuevas")}, de ${published.length} cursos para ${who}.`);
      parts.push(...(result.already > 0 ? [`${plural(result.already, "ya estaba hecha", "ya estaban hechas")}.`] : []));
    } else {
      parts.push(`${who} ya ${one ? "tenía" : "tenían"} los ${published.length} cursos.`);
    }
  }
  if (result.trained > 0) {
    parts.push(`Quedó registrada la capacitación en ${plural(result.trained, "asignación que ya estaba abierta", "asignaciones que ya estaban abiertas")}.`);
  }
  if (result.unpublished.length > 0) {
    const many = result.unpublished.length > 1;
    parts.push(
      `${listText(result.unpublished)} no se ${many ? "asignaron porque no están publicados" : "asignó porque no está publicado"}.`
    );
  }
  return parts.join(" ");
}
