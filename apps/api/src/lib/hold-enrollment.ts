import type { Db } from "./notify.js";

/**
 * Aparta la asignación mientras dura la transacción, para que dos toques a la vez, o las
 * dos últimas clases desde dos teléfonos, pasen una tras otra. Falso si no la tiene.
 */
export async function holdEnrollment(tx: Db, userId: string, courseId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "Enrollment" WHERE "userId" = ${userId} AND "courseId" = ${courseId} FOR UPDATE`;
  return rows.length > 0;
}
