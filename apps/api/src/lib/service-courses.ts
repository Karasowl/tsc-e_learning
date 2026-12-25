/** Los cursos que pide un servicio. La lista se manda completa y reemplaza a la anterior. */
import type { Prisma } from "@prisma/client";
import { takeTurn } from "./batches.js";
import { badRequest } from "./http.js";
import { transaction } from "./notify.js";
import { listText, plural } from "./text.js";

/** Sin días, vale el plazo del curso. Sin puestos, se le pide a todos. */
type CourseLink = { courseId: string; dueDays: number | null; positions: string[] };

const describe = (link: CourseLink) =>
  [
    link.dueDays === null ? "con el plazo del curso" : `con ${plural(link.dueDays, "día", "días")}`,
    link.positions.length === 0 ? "para todos" : `solo para ${listText(link.positions)}`
  ].join(" ");

/** Guarda la lista y cuenta en una frase qué cambió. `changes` null: ya estaba así. */
export async function replaceCourses({ serviceId, courses, givable, now }: {
  serviceId: string;
  courses: CourseLink[];
  /** Los que puede dar quien los agrega. */
  givable: Prisma.CourseWhereInput;
  now: Date;
}): Promise<{ name: string; changes: string | null }> {
  return transaction(async (tx) => {
    await takeTurn(tx);
    const { name, courses: before } = await tx.service.findUniqueOrThrow({
      where: { id: serviceId },
      select: { name: true, courses: { orderBy: { createdAt: "asc" }, select: { courseId: true, dueDays: true, positions: true } } }
    });
    const known = await tx.course.findMany({
      where: { OR: [{ id: { in: before.map((item) => item.courseId) } }, { AND: [{ id: { in: courses.map((item) => item.courseId) } }, givable] }] },
      select: { id: true, title: true, status: true }
    });
    const courseOf = new Map(known.map((course) => [course.id, course]));
    const title = (item: CourseLink) => courseOf.get(item.courseId)!.title;
    if (courses.some((item) => !courseOf.has(item.courseId))) {
      throw badRequest("Uno de los cursos que elegiste ya no existe. Actualiza la pantalla y elige otra vez.");
    }

    const beforeOf = new Map(before.map((item) => [item.courseId, item]));
    const wanted = new Set(courses.map((item) => item.courseId));
    const added = courses.filter((item) => !beforeOf.has(item.courseId));
    const removed = before.filter((item) => !wanted.has(item.courseId));
    const changed = courses.filter((item) => {
      const old = beforeOf.get(item.courseId);
      return old && describe(old) !== describe(item);
    });
    const archived = added.filter((item) => courseOf.get(item.courseId)!.status === "ARCHIVED");
    if (archived.length > 0) {
      const names = listText(archived.map(title));
      throw badRequest(`${names} ${archived.length === 1 ? "está archivado" : "están archivados"}. Elige otro curso.`);
    }

    const sameOrder = before.map((item) => item.courseId).join() === courses.map((item) => item.courseId).join();
    if (sameOrder && changed.length === 0) {
      return { name, changes: null };
    }
    await tx.serviceCourse.deleteMany({ where: { serviceId } });
    // La fecha guarda el orden en que se acomodaron.
    await tx.serviceCourse.createMany({
      data: courses.map((item, index) => ({ ...item, serviceId, createdAt: new Date(now.getTime() + index) }))
    });
    const parts = [
      added.length > 0 ? `agregó ${listText(added.map((item) => `${title(item)} ${describe(item)}`))}` : "",
      removed.length > 0 ? `quitó ${listText(removed.map(title))}` : "",
      ...changed.map((item) => `cambió ${title(item)}, antes ${describe(beforeOf.get(item.courseId)!)} y ahora ${describe(item)}`)
    ].filter(Boolean);
    return { name, changes: parts.length > 0 ? listText(parts) : "cambió el orden" };
  });
}
