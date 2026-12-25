/** A quién le toca cada anuncio, al publicarlo y al leerlo. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { AnnouncementItem } from "../contract.js";
import type { Db } from "./notify.js";
import { iso } from "./views.js";

export const announcementSelect = {
  id: true,
  title: true,
  body: true,
  scope: true,
  courseId: true,
  serviceId: true,
  authorId: true,
  publishedAt: true,
  createdAt: true,
  author: { select: { displayName: true } },
  course: { select: { title: true } },
  service: { select: { name: true } }
} satisfies Prisma.AnnouncementSelect;
export type AnnouncementData = Prisma.AnnouncementGetPayload<{ select: typeof announcementSelect }>;

export function announcementItem(row: AnnouncementData): AnnouncementItem {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    date: iso(row.publishedAt ?? row.createdAt),
    authorName: row.author?.displayName ?? null,
    scopeLabel: row.scope === "COURSE" ? (row.course?.title ?? "Un curso") : row.scope === "SERVICE" ? (row.service?.name ?? "Un servicio") : "Para todos"
  };
}

/** Cuántos se pueden releer desde la app. */
export const RECENT = 30;

/**
 * Personas a las que les llega: todas las cuentas activas, las que llevan el curso (y
 * quien lo imparte) o las que trabajan hoy en el servicio (y sus responsables).
 */
export async function announcementAudience(
  client: Db,
  to: { scope: AnnouncementData["scope"]; courseId: string | null; serviceId: string | null }
): Promise<string[]> {
  const where: Prisma.UserWhereInput =
    to.scope === "GLOBAL"
      ? {}
      : to.scope === "COURSE"
        ? {
            OR: [
              { enrollments: { some: { courseId: to.courseId ?? "", status: { not: "SUSPENDED" } } } },
              { authoredCourses: { some: { id: to.courseId ?? "" } } }
            ]
          }
        : {
            OR: [
              { serviceAssignments: { some: { serviceId: to.serviceId ?? "", endedAt: null } } },
              { managedServices: { some: { serviceId: to.serviceId ?? "" } } }
            ]
          };
  const people = await client.user.findMany({ where: { AND: [{ status: "ACTIVE" }, where] }, select: { id: true } });
  return people.map((person) => person.id);
}

/** Los anuncios que le tocan hoy a una persona, y además los de `received`, del más nuevo al más viejo. */
export async function announcementsFor(userId: string, take = RECENT, received: string[] = []): Promise<AnnouncementItem[]> {
  const rows = await getPrisma().announcement.findMany({
    where: {
      publishedAt: { not: null },
      OR: [
        { scope: "GLOBAL" },
        {
          scope: "COURSE",
          course: { OR: [{ teacherId: userId }, { enrollments: { some: { userId, status: { not: "SUSPENDED" } } } }] }
        },
        {
          scope: "SERVICE",
          service: { OR: [{ managers: { some: { userId } } }, { assignments: { some: { userId, endedAt: null } } }] }
        },
        { id: { in: received } }
      ]
    },
    orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
    take,
    select: announcementSelect
  });
  return rows.map(announcementItem);
}
