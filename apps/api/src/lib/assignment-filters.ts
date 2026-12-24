/** Filtros de la lista de asignaciones. Se combinan entre sí y con el alcance de quien pregunta. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { AuthContext } from "./auth.js";
import { enrollmentScope } from "./scope.js";
import { matchesSearch, peopleMatching } from "./search.js";
import { getSettings } from "./settings.js";
import { endOfLocalDay } from "./time.js";

export type AssignmentFilters = {
  search?: string | undefined;
  courseId?: string | undefined;
  userId?: string | undefined;
  serviceId?: string | undefined;
  clientId?: string | undefined;
  due?: "WEEK" | "EXPIRING" | undefined;
};

/** Por persona (nombre, número de empleado, correo o celular) o por el título del curso. */
async function matching(search: string | undefined): Promise<Prisma.EnrollmentWhereInput> {
  if (!search) {
    return {};
  }
  const [people, courses] = await Promise.all([
    peopleMatching(search),
    getPrisma().course.findMany({ select: { id: true, title: true } })
  ]);
  const courseIds = courses.filter((course) => matchesSearch(search, course.title)).map((course) => course.id);
  return { OR: [{ user: people }, { courseId: { in: courseIds } }] };
}

async function dueWhere(due: AssignmentFilters["due"], now: Date): Promise<Prisma.EnrollmentWhereInput> {
  if (due === "WEEK") {
    return { status: "ACTIVE", expiresAt: { gte: now, lte: endOfLocalDay(now, 7) } };
  }
  if (due === "EXPIRING") {
    const { certificates } = await getSettings();
    // También quien ya empezó a renovar: mientras no termine, se le puede vencer.
    return { status: { not: "SUSPENDED" }, accreditedUntil: { gte: now, lte: endOfLocalDay(now, certificates.expiringDays) } };
  }
  return {};
}

export async function assignmentWhere(auth: AuthContext, filters: AssignmentFilters, now: Date): Promise<Prisma.EnrollmentWhereInput> {
  const { userId, courseId, serviceId, clientId } = filters;
  const worksIn = (service: Prisma.ServiceAssignmentWhereInput): Prisma.EnrollmentWhereInput => ({
    user: { serviceAssignments: { some: { endedAt: null, ...service } } }
  });
  return {
    AND: [
      enrollmentScope(auth),
      // Quien ya no trabaja aquí solo sale si se pregunta por esa persona.
      userId ? { userId } : { user: { status: { not: "DISABLED" } } },
      courseId ? { courseId } : {},
      serviceId ? worksIn({ serviceId }) : {},
      clientId ? worksIn({ service: { clientId } }) : {},
      await dueWhere(filters.due, now),
      await matching(filters.search)
    ]
  };
}
