/**
 * Pone al día a la gente de un curso cuando cambia lo que hace falta para terminarlo. Nunca le
 * quita su acreditación a nadie.
 */
import { isDeepStrictEqual } from "node:util";
import type { Prisma } from "@prisma/client";
import { refreshCourse } from "./completion.js";
import { transaction, type Db } from "./notify.js";
import { reopenReinforcements } from "./reinforcement.js";

/** De esto depende quién ya terminó. El examen archivado cuenta porque se lleva sus refuerzos. */
const needsSelect = {
  status: true,
  requiresSession: true,
  lessons: { orderBy: { id: "asc" }, select: { id: true } },
  quizzes: { where: { status: { not: "DRAFT" } }, orderBy: { id: "asc" }, select: { id: true, status: true } }
} satisfies Prisma.CourseSelect;

/**
 * Hace un cambio y, si con él cambió lo que se pide para acreditar, pone al día a la gente.
 * `next` dice desde dónde falta seguir con `finishRecalculation`.
 *
 * Mientras el curso no está publicado no hace falta: publicarlo pone a todos al día.
 */
export async function withRecalculation<T>(
  tx: Db,
  input: { courseId: string; now: Date },
  work: () => Promise<T>
): Promise<{ result: T; next: string | null }> {
  const needs = () => tx.course.findUniqueOrThrow({ where: { id: input.courseId }, select: needsSelect });
  const before = await needs();
  const result = await work();
  const after = await needs();
  const pending = after.status === "PUBLISHED" && !isDeepStrictEqual(before, after);
  return { result, next: pending ? await recalculate(tx, input) : null };
}

/** Lo que no cupo en la transacción del cambio, cuando el curso lo lleva mucha gente. */
export async function finishRecalculation(courseId: string, from: string | null): Promise<void> {
  for (let after = from; after; ) {
    after = await transaction((tx) => recalculate(tx, { courseId, now: new Date(), after }));
  }
}

async function recalculate(tx: Db, input: { courseId: string; now: Date; after?: string | null }): Promise<string | null> {
  const { courseId, now } = input;
  const next = await refreshCourse(tx, input);

  // Un refuerzo de un examen que ya no se aplica, o de quien acaba de terminar, se quedaría
  // en la lista de pendientes sin que nadie pueda cerrarlo.
  const pointless: Prisma.ReinforcementWhereInput = {
    courseId,
    status: "PENDING",
    OR: [{ quiz: { status: "ARCHIVED" } }, { user: { enrollments: { some: { courseId, status: "COMPLETED" } } } }]
  };
  const cases = await tx.reinforcement.findMany({ where: pointless, select: { userId: true } });
  if (cases.length > 0) {
    await tx.reinforcement.updateMany({ where: pointless, data: { status: "CANCELLED", resolvedAt: now } });
    await tx.enrollment.updateMany({
      where: {
        courseId,
        userId: { in: cases.map((item) => item.userId) },
        user: { reinforcements: { none: { courseId, status: "PENDING" } } }
      },
      data: { reinforcementPending: false }
    });
  }
  await reopenReinforcements(tx, { courseId });
  return next;
}
