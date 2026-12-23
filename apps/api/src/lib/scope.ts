/**
 * Sobre qué cursos, personas y servicios puede actuar cada quien. Los permisos dicen
 * qué se puede hacer (lib/permissions.ts) y esto dice sobre quién:
 *
 *  - Administración: todo.
 *  - Instructor: los cursos que imparte, los servicios de los que es responsable, la
 *    gente inscrita en esos cursos o asignada a esos servicios, y las cuentas que dio
 *    de alta. Con COURSES_ALL ve además los cursos de los demás.
 *
 * Cada función devuelve un filtro de Prisma que se combina con AND en la consulta.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { can, isAdmin, isStaff, type AuthContext } from "./auth.js";
import { forbidden, notFound } from "./http.js";

/** Ve y edita todos los cursos. */
export function seesAllCourses(auth: AuthContext) {
  return isAdmin(auth) || can(auth, "COURSES_ALL");
}

/** Cursos cuyos resultados puede ver y que, con permiso, puede editar. */
export function courseScope(auth: AuthContext): Prisma.CourseWhereInput {
  return seesAllCourses(auth) ? {} : { teacherId: auth.userId };
}

/** Servicios que puede ver. */
export function serviceScope(auth: AuthContext): Prisma.ServiceWhereInput {
  return isAdmin(auth) ? {} : { managers: { some: { userId: auth.userId } } };
}

/** Personas cuyo expediente puede ver. */
export function personScope(auth: AuthContext): Prisma.UserWhereInput {
  if (isAdmin(auth)) {
    return {};
  }
  return {
    OR: [
      { createdById: auth.userId },
      { enrollments: { some: { course: { teacherId: auth.userId } } } },
      { serviceAssignments: { some: { endedAt: null, service: { managers: { some: { userId: auth.userId } } } } } }
    ]
  };
}

/** Asignaciones que puede ver: las de sus cursos y las de la gente de sus servicios. */
export function enrollmentScope(auth: AuthContext): Prisma.EnrollmentWhereInput {
  if (isAdmin(auth)) {
    return {};
  }
  return {
    OR: [
      { course: { teacherId: auth.userId } },
      {
        user: {
          serviceAssignments: { some: { endedAt: null, service: { managers: { some: { userId: auth.userId } } } } }
        }
      }
    ]
  };
}

/** Refuerzos que le tocan: los de sus cursos, los de su gente y los que le asignaron. */
export function reinforcementScope(auth: AuthContext): Prisma.ReinforcementWhereInput {
  if (isAdmin(auth)) {
    return {};
  }
  return {
    OR: [
      { assigneeId: auth.userId },
      { course: { teacherId: auth.userId } },
      {
        user: {
          serviceAssignments: { some: { endedAt: null, service: { managers: { some: { userId: auth.userId } } } } }
        }
      }
    ]
  };
}

/** Puede cambiar el contenido de este curso. */
export function canEditCourse(auth: AuthContext, course: { teacherId: string | null }): boolean {
  if (!isStaff(auth)) {
    return false;
  }
  if (can(auth, "COURSES_ALL")) {
    return true;
  }
  return can(auth, "COURSES_CREATE") && course.teacherId === auth.userId;
}

/** Puede ver el curso por dentro y sus resultados, aunque no lo edite. */
export function canSeeCourseResults(auth: AuthContext, course: { teacherId: string | null }): boolean {
  return isStaff(auth) && (seesAllCourses(auth) || course.teacherId === auth.userId);
}

/** Lanza 404 si la persona no existe o está fuera del alcance de quien pregunta. */
export async function assertPersonInScope(auth: AuthContext, userId: string): Promise<void> {
  const found = await getPrisma().user.findFirst({ where: { AND: [{ id: userId }, personScope(auth)] }, select: { id: true } });
  if (!found) {
    throw notFound("No encontramos a esa persona.");
  }
}

/** Lanza 404 si el servicio no existe o no le toca. */
export async function assertServiceInScope(auth: AuthContext, serviceId: string): Promise<void> {
  const found = await getPrisma().service.findFirst({
    where: { AND: [{ id: serviceId }, serviceScope(auth)] },
    select: { id: true }
  });
  if (!found) {
    throw notFound("No encontramos ese servicio.");
  }
}

/** Curso que puede editar, o error. */
export async function assertCanEditCourse(auth: AuthContext, courseId: string): Promise<void> {
  const course = await getPrisma().course.findUnique({ where: { id: courseId }, select: { teacherId: true } });
  if (!course) {
    throw notFound("No encontramos ese curso.");
  }
  if (!canEditCourse(auth, course)) {
    throw forbidden("Este curso es de otra persona.");
  }
}
