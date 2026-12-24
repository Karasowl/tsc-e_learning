/** Acomodar secciones, clases, preguntas y opciones sin que dos queden en el mismo lugar. */
import { Prisma } from "@prisma/client";
import type { Db } from "./notify.js";

/** Lugar provisional. Ninguna lista llega ahí. */
export const LAST_PLACE = 1_000_000;

/**
 * Numera desde 1 en el orden en que vienen. Tienen que ser todas las que comparten
 * numeración. La base no acepta dos iguales ni por un instante, así que primero se apartan
 * todas y luego toman su lugar.
 */
export async function setOrder(tx: Db, table: "CourseModule" | "Question" | "QuestionOption", ids: string[]): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  const name = Prisma.raw(`"${table}"`);
  await tx.$executeRaw`
    UPDATE ${name} AS item SET position = ${LAST_PLACE} + wanted.place
    FROM unnest(${ids}::text[]) WITH ORDINALITY AS wanted(id, place)
    WHERE item.id = wanted.id`;
  await tx.$executeRaw`UPDATE ${name} SET position = position - ${LAST_PLACE} WHERE id = ANY(${ids}::text[])`;
}

/**
 * Numera las clases de corrido en todo el curso: por sección y, dentro de cada una, en el
 * orden que ya tenían. Lo importado venía numerado por sección.
 */
export async function numberLessons(tx: Db, courseId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE "Lesson" AS lesson SET position = placed.place
    FROM (
      SELECT item.id, row_number() OVER (ORDER BY section.position NULLS LAST, item.position, item.id) AS place
      FROM "Lesson" AS item LEFT JOIN "CourseModule" AS section ON section.id = item."moduleId"
      WHERE item."courseId" = ${courseId}
    ) AS placed
    WHERE lesson.id = placed.id AND lesson.position <> placed.place`;
}

/** La lista que mandaron trae exactamente lo que hay: ni falta, ni sobra, ni se repite nada. */
export function sameItems(current: string[], wanted: string[]): boolean {
  const ids = new Set(wanted);
  return ids.size === wanted.length && ids.size === current.length && current.every((id) => ids.has(id));
}
