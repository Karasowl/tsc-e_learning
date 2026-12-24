/** Pone al día a la gente de un curso cuando cambia lo que hace falta para terminarlo. */
import type { Prisma } from "@prisma/client";
import { refreshCourse } from "./completion.js";
import type { Db } from "./notify.js";

/**
 * Hay que llamarla al agregar o quitar una clase, al publicar, retirar o quitar un examen y
 * al dejar de pedir la capacitación en sitio. Nunca le quita su acreditación a nadie.
 *
 * Mientras el curso no está publicado no hace nada: publicarlo pone a todos al día.
 */
export async function recalculate(tx: Db, input: { courseId: string; now: Date }): Promise<void> {
  const { courseId, now } = input;
  const course = await tx.course.findUniqueOrThrow({ where: { id: courseId }, select: { status: true } });
  if (course.status !== "PUBLISHED") {
    return;
  }
  await refreshCourse(tx, { courseId, now });

  // Un refuerzo de un examen que ya no se aplica, o de quien acaba de terminar, se quedaría
  // en la lista de pendientes sin que nadie pueda cerrarlo.
  const pointless: Prisma.ReinforcementWhereInput = {
    courseId,
    status: "PENDING",
    OR: [{ quiz: { status: "ARCHIVED" } }, { user: { enrollments: { some: { courseId, status: "COMPLETED" } } } }]
  };
  const cases = await tx.reinforcement.findMany({ where: pointless, select: { userId: true } });
  if (cases.length === 0) {
    return;
  }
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
