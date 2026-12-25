/**
 * Personas que la importación dejó como acreditadas sin nada que lo respalde.
 *
 * En la plataforma anterior "completed" quería decir inscripción vigente, y la importación lo
 * tomó como curso terminado. Mientras sigan así cuentan a favor en el cumplimiento y en los
 * reportes que se le mandan a los clientes.
 *
 * Respalda una acreditación: su constancia, o haber aprobado todos los exámenes del curso, o,
 * si el curso no tiene examen, haber visto todas sus clases. Los cursos sin clases ni
 * examen no se tocan, porque nadie podría volver a terminarlos.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { refreshProgress } from "./completion.js";
import type { Db } from "./notify.js";

export type Unproven = {
  id: string;
  userId: string;
  courseId: string;
  personName: string;
  courseTitle: string;
  lessonsDone: number;
  lessons: number;
  bestScore: number | null;
};

export async function unprovenAccreditations(db: Db = getPrisma()): Promise<Unproven[]> {
  const rows = await db.$queryRaw<Array<Omit<Unproven, "bestScore"> & { bestScore: Prisma.Decimal | null }>>`
    SELECT * FROM (
      SELECT e.id, e."userId", e."courseId", u."displayName" AS "personName", c.title AS "courseTitle",
        (SELECT count(*)::int FROM "Lesson" l WHERE l."courseId" = e."courseId") AS lessons,
        (SELECT count(*)::int FROM "LessonProgress" p JOIN "Lesson" l ON l.id = p."lessonId"
          WHERE l."courseId" = e."courseId" AND p."userId" = e."userId" AND p."completedAt" IS NOT NULL) AS "lessonsDone",
        (SELECT count(*)::int FROM "Quiz" q WHERE q."courseId" = e."courseId" AND q.status = 'PUBLISHED') AS exams,
        (SELECT count(DISTINCT a."quizId")::int FROM "QuizAttempt" a JOIN "Quiz" q ON q.id = a."quizId"
          WHERE q."courseId" = e."courseId" AND q.status = 'PUBLISHED' AND a."userId" = e."userId"
            AND a.status = 'PASSED' AND NOT a.preview) AS "examsPassed",
        (SELECT max(a."scorePercent") FROM "QuizAttempt" a JOIN "Quiz" q ON q.id = a."quizId"
          WHERE q."courseId" = e."courseId" AND a."userId" = e."userId" AND NOT a.preview) AS "bestScore"
      FROM "Enrollment" e JOIN "User" u ON u.id = e."userId" JOIN "Course" c ON c.id = e."courseId"
      WHERE e."sourceSystem" IS NOT NULL AND e.status = 'COMPLETED' AND e.cycle = 1
        AND NOT EXISTS (SELECT 1 FROM "Certificate" x WHERE x."userId" = e."userId" AND x."courseId" = e."courseId")
    ) s
    WHERE s.lessons + s.exams > 0
      AND CASE WHEN s.exams > 0 THEN s."examsPassed" < s.exams ELSE s."lessonsDone" < s.lessons END
    ORDER BY s."courseTitle", s."personName"`;
  return rows.map(({ id, userId, courseId, personName, courseTitle, lessonsDone, lessons, bestScore }) => ({
    id,
    userId,
    courseId,
    personName,
    courseTitle,
    lessonsDone,
    lessons,
    bestScore: bestScore === null ? null : Number(bestScore)
  }));
}

/**
 * Las regresa a "en curso" con el avance que sí tienen. Quedan sin fecha límite para que
 * nadie amanezca fuera de plazo, y a nadie se le avisa.
 */
export async function reopenUnproven(now = new Date()): Promise<Unproven[]> {
  return getPrisma().$transaction(
    async (tx) => {
      const rows = await unprovenAccreditations(tx);
      if (rows.length === 0) {
        return rows;
      }
      await tx.enrollment.updateMany({
        where: { id: { in: rows.map((row) => row.id) } },
        data: { status: "ACTIVE", completedAt: null, accreditedAt: null, accreditedUntil: null, scorePercent: null, expiresAt: null }
      });
      for (const row of rows) {
        await refreshProgress(tx, { userId: row.userId, courseId: row.courseId, now, activity: false });
      }
      await tx.auditEvent.create({
        data: {
          actorId: null,
          action: "ENROLLMENT_BULK_UPDATED",
          summary: `Se regresaron a "en curso" ${rows.length} acreditaciones de la plataforma anterior que no tenían constancia, examen aprobado ni clases vistas`,
          metadata: { userIds: [...new Set(rows.map((row) => row.userId))] }
        }
      });
      return rows;
    },
    { maxWait: 30_000, timeout: 300_000 }
  );
}
