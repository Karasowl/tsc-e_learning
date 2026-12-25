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
import type { CourseStatus, Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { can, isAdmin, isStaff, type AuthContext } from "./auth.js";
import { forbidden, notFound } from "./http.js";
import type { Db } from "./notify.js";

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

/**
 * Personas cuya cuenta puede cambiar. Son menos que las que ve: tomar su curso o apoyar en su
 * servicio no le entrega la cuenta de quien trabaja en el de otra persona.
 */
export function managedPersonScope(auth: AuthContext): Prisma.UserWhereInput {
  if (isAdmin(auth)) {
    return {};
  }
  const mine = { managers: { some: { userId: auth.userId } } } satisfies Prisma.ServiceWhereInput;
  return {
    OR: [
      { createdById: auth.userId },
      { serviceAssignments: { some: { endedAt: null, service: mine }, none: { endedAt: null, service: { status: "ACTIVE", NOT: mine } } } }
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

type EditedCourse = { teacherId: string | null; status: CourseStatus };

/** Le toca a esta persona, esté publicado o no. */
function ownsCourse(auth: AuthContext, course: EditedCourse): boolean {
  return isStaff(auth) && (can(auth, "COURSES_ALL") || (can(auth, "COURSES_CREATE") && course.teacherId === auth.userId));
}

/**
 * Puede cambiar el contenido de este curso. Lo que se cambia en uno publicado lo ven los
 * colaboradores en el momento, así que pide poder publicar: si no, bastaría con esperar a
 * que lo aprobaran para meterle cosas que nadie revisó.
 */
export function canEditCourse(auth: AuthContext, course: EditedCourse): boolean {
  return ownsCourse(auth, course) && (course.status !== "PUBLISHED" || can(auth, "COURSES_PUBLISH"));
}

/** Lanza 403 si no puede cambiar el contenido de este curso, y dice qué puede hacer. */
export function assertEditable(auth: AuthContext, course: EditedCourse): void {
  if (canEditCourse(auth, course)) {
    return;
  }
  if (ownsCourse(auth, course)) {
    throw forbidden(
      "Este curso ya está publicado y los cambios los verían todos. Pide que lo regresen a borrador, o duplícalo y manda la copia a revisión."
    );
  }
  throw course.teacherId === auth.userId ? forbidden() : forbidden("Este curso es de otra persona.");
}

/** Puede ver el curso por dentro y sus resultados, aunque no lo edite. */
export function canSeeCourseResults(auth: AuthContext, course: { teacherId: string | null }): boolean {
  return isStaff(auth) && (seesAllCourses(auth) || course.teacherId === auth.userId);
}

/** De los cursos de otras personas, los que puede dar quien lleva servicios. Las consignas de un sitio son nada más de quien lo lleva. */
const forServices = (auth: AuthContext) =>
  ({ OR: [{ kind: "COURSE" }, { serviceCourses: { some: { service: serviceScope(auth) } } }] }) satisfies Prisma.CourseWhereInput;

/**
 * Cursos que le puede dar a alguien: los suyos y, si tiene servicios a su cargo, todo lo
 * publicado menos las consignas de otros servicios. Es la misma regla de `assertCanGive`, para
 * escoger el curso y para abrir sus clases.
 */
export async function givableCourses(auth: AuthContext): Promise<Prisma.CourseWhereInput> {
  const mine = courseScope(auth);
  if (seesAllCourses(auth) || !(can(auth, "ASSIGNMENTS_MANAGE") || can(auth, "TRAINING_RELEASE"))) {
    return mine;
  }
  const services = await getPrisma().service.count({ where: { AND: [{ status: "ACTIVE" }, serviceScope(auth)] } });
  return services > 0 ? { OR: [mine, { status: "PUBLISHED", ...forServices(auth) }] } : mine;
}

/**
 * A quién le puede dar estos cursos: los que imparte, a cualquiera. Los de los demás, a la
 * gente de sus servicios. Así un supervisor capacita a su gente con todo lo que tiene TSC.
 */
export async function assertCanGive(
  client: Db,
  auth: AuthContext,
  courses: Array<{ id: string; teacherId: string | null }>,
  userIds: string[]
): Promise<void> {
  const others = courses.filter((course) => course.teacherId !== auth.userId).map((course) => course.id);
  if (seesAllCourses(auth) || others.length === 0) {
    return;
  }
  const allowed = await client.course.count({ where: { AND: [{ id: { in: others } }, forServices(auth)] } });
  if (allowed < new Set(others).size) {
    throw forbidden("Las consignas de un servicio las da quien lo lleva. Pídeselo a esa persona o a la administración.");
  }
  const people = new Set(userIds);
  const mine = await client.user.count({
    where: { id: { in: [...people] }, serviceAssignments: { some: { endedAt: null, service: serviceScope(auth) } } }
  });
  if (mine < people.size) {
    throw forbidden("Un curso que imparte otra persona solo se lo puedes dar a la gente de tus servicios.");
  }
}

/** Un instructor también toma cursos, y ni se capacita ni se abre su examen él solo. */
export function assertNotOwn(auth: AuthContext, userIds: string[], message: string): void {
  if (!isAdmin(auth) && userIds.includes(auth.userId)) {
    throw forbidden(message);
  }
}

/** Un curso para todos se le asigna a toda la empresa, y eso pide poder asignar. */
export function assertCanGiveAll(auth: AuthContext): void {
  if (!can(auth, "ASSIGNMENTS_MANAGE")) {
    throw forbidden("Un curso para todos se le asigna a toda la empresa, y tu cuenta no puede asignar. Pídeselo a la administración.");
  }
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
  const course = await getPrisma().course.findUnique({ where: { id: courseId }, select: { teacherId: true, status: true } });
  if (!course) {
    throw notFound("No encontramos ese curso.");
  }
  assertEditable(auth, course);
}
