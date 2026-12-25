/**
 * Cumplimiento: cuántos de los que tienen que estar acreditados ya lo están. Una sola
 * forma de contar para listas, tableros y reportes, para que ningún número contradiga a
 * otro.
 *
 *  - No cuentan las asignaciones en pausa ni las cuentas dadas de baja.
 *  - Lo que alguien adelanta por su cuenta cuenta hasta que lo acredita: querer crecer no
 *    le baja el número.
 *  - Está acreditado quien tiene vigente el curso, aunque ya lo esté renovando.
 *  - En un servicio se cuenta a cada persona que trabaja ahí por cada curso publicado que
 *    el servicio le pide según su puesto, lo tenga asignado o no: lo que nadie le ha
 *    asignado también le falta.
 */
import type { CourseKind, CourseStatus, Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { Compliance, SiteOrdersState } from "../contract.js";
import type { Db } from "./notify.js";
import { normalizeText } from "./search.js";
import { trafficLight, type OrgSettings } from "./settings.js";
import {
  accreditedWhere,
  compliancePercent,
  isAccredited,
  isOverdue,
  trainingFactsSelect,
  trainingStatus,
  trainingStatusWhere,
  type TrainingStatus
} from "./training-status.js";

export type Counts = { assigned: number; accredited: number };
export type TrainingCounts = Counts & {
  /** Los que lo llevan, también quien lo adelanta por su cuenta. */
  enrolled: number;
  /** Se les pasó el plazo, esperen o no refuerzo. */
  overdue: number;
  reinforcement: number;
};

const NONE: TrainingCounts = { assigned: 0, accredited: 0, enrolled: 0, overdue: 0, reinforcement: 0 };

export function toCompliance(counts: Counts, light: OrgSettings["light"]): Compliance {
  const percent = compliancePercent(counts.accredited, counts.assigned);
  return { assigned: counts.assigned, accredited: counts.accredited, percent, light: trafficLight(percent, light) };
}

/**
 * Lo que la persona tiene que acreditar. Deja fuera lo que ella misma empezó sin que nadie se lo
 * pidiera (POST /me/growth/start), mientras no lo acredite. Si después se lo pide TSC, su servicio o
 * su puesto, applyAssignments cambia quién lo asignó y ya cuenta.
 */
export function expectedWhere(now: Date): Prisma.EnrollmentWhereInput {
  const { userId } = getPrisma().enrollment.fields;
  return {
    OR: [
      { assignedById: null },
      { assignedById: { not: { equals: userId } } },
      { serviceId: { not: null } },
      { expiresAt: { not: null } },
      { dueDays: { not: null } },
      accreditedWhere(now)
    ]
  };
}

/** Asignaciones abiertas o terminadas de cuentas vigentes. */
const countedEnrollments: Prisma.EnrollmentWhereInput = {
  status: { not: "SUSPENDED" },
  user: { status: { not: "DISABLED" } }
};

export function overdueWhere(now: Date): Prisma.EnrollmentWhereInput {
  return { OR: [{ status: "EXPIRED" }, { status: "ACTIVE", expiresAt: { lt: now } }] };
}

/** Cuenta por curso o por persona. Lo que no tiene asignaciones no aparece: usa `countsOf`. */
export async function countBy(
  field: "courseId" | "userId",
  where: Prisma.EnrollmentWhereInput,
  now: Date
): Promise<Map<string, TrainingCounts>> {
  const prisma = getPrisma();
  const group = (extra: Prisma.EnrollmentWhereInput) =>
    prisma.enrollment.groupBy({
      by: [field],
      where: { AND: [countedEnrollments, where, extra] },
      _count: { _all: true }
    });
  const [enrolled, assigned, accredited, overdue, reinforcement] = await Promise.all([
    group({}),
    group(expectedWhere(now)),
    group(accreditedWhere(now)),
    group(overdueWhere(now)),
    group(trainingStatusWhere("REINFORCEMENT", now))
  ]);
  const result = new Map<string, TrainingCounts>();
  const add = (rows: typeof assigned, key: keyof TrainingCounts) => {
    for (const row of rows) {
      const counts = result.get(row[field]) ?? { ...NONE };
      counts[key] = row._count._all;
      result.set(row[field], counts);
    }
  };
  add(enrolled, "enrolled");
  add(assigned, "assigned");
  add(accredited, "accredited");
  add(overdue, "overdue");
  add(reinforcement, "reinforcement");
  return result;
}

export function countsOf(map: Map<string, TrainingCounts>, id: string): TrainingCounts {
  return map.get(id) ?? { ...NONE };
}

/** Totales de un grupo de asignaciones. */
export async function countAll(
  where: Prisma.EnrollmentWhereInput,
  now: Date
): Promise<TrainingCounts & { people: number }> {
  const prisma = getPrisma();
  const count = (extra: Prisma.EnrollmentWhereInput) =>
    prisma.enrollment.count({ where: { AND: [countedEnrollments, where, extra] } });
  const [enrolled, assigned, accredited, overdue, reinforcement, people] = await Promise.all([
    count({}),
    count(expectedWhere(now)),
    count(accreditedWhere(now)),
    count(overdueWhere(now)),
    count(trainingStatusWhere("REINFORCEMENT", now)),
    prisma.enrollment.groupBy({ by: ["userId"], where: { AND: [countedEnrollments, where] } })
  ]);
  return { assigned, accredited, enrolled, overdue, reinforcement, people: people.length };
}

// ---------------------------------------------------------------------------
// Servicios
// ---------------------------------------------------------------------------

/** Un curso que el servicio pide solo a ciertos puestos, escritos con o sin acentos. Sin puestos, se lo pide a todos. */
export function courseAppliesTo(positions: string[], position: string | null | undefined): boolean {
  const mine = normalizeText(position ?? "");
  return positions.length === 0 || positions.some((wanted) => normalizeText(wanted) === mine);
}

export type ServiceStatsCourse = Counts & {
  courseId: string;
  title: string;
  kind: CourseKind;
  status: CourseStatus;
  positions: string[];
  dueDays: number | null;
};

export type ServiceStatsPerson = {
  userId: string;
  position: string | null;
  startedAt: Date;
  /** Cursos publicados que el servicio le pide. */
  required: string[];
  accredited: string[];
  /** `status` null: nadie se lo ha asignado. */
  missing: Array<{ courseId: string; status: TrainingStatus | null; dueAt: Date | null; overdue: boolean }>;
  /** Tiene al día todo lo que le pide, y le pide al menos algo. */
  ready: boolean;
};

export type ServiceStats = Counts & {
  id: string;
  clientId: string | null;
  people: ServiceStatsPerson[];
  courses: ServiceStatsCourse[];
  ready: number;
  siteOrders: SiteOrdersState;
};

/** Cómo va cada servicio, con su gente y sus cursos. */
export async function serviceStats(
  where: Prisma.ServiceWhereInput,
  now: Date,
  client: Db = getPrisma()
): Promise<Map<string, ServiceStats>> {
  const services = await client.service.findMany({
    where,
    select: {
      id: true,
      clientId: true,
      courses: {
        orderBy: { createdAt: "asc" },
        select: {
          dueDays: true,
          positions: true,
          course: { select: { id: true, title: true, kind: true, status: true } }
        }
      },
      assignments: {
        where: { endedAt: null, user: { status: { not: "DISABLED" } } },
        orderBy: { startedAt: "desc" },
        select: {
          userId: true,
          position: true,
          startedAt: true,
          user: { select: { jobProfile: { select: { name: true } } } }
        }
      }
    }
  });

  const userIds = new Set(services.flatMap((service) => service.assignments.map((item) => item.userId)));
  const courseIds = new Set(services.flatMap((service) => service.courses.map((item) => item.course.id)));
  const enrollments =
    userIds.size === 0 || courseIds.size === 0
      ? []
      : await client.enrollment.findMany({
          where: { userId: { in: [...userIds] }, courseId: { in: [...courseIds] } },
          select: { ...trainingFactsSelect, userId: true, courseId: true }
        });
  const byKey = new Map(enrollments.map((item) => [`${item.userId}:${item.courseId}`, item]));

  const result = new Map<string, ServiceStats>();
  for (const service of services) {
    const courses = service.courses.map(
      (item): ServiceStatsCourse => ({
        courseId: item.course.id,
        title: item.course.title,
        kind: item.course.kind,
        status: item.course.status,
        positions: item.positions,
        dueDays: item.dueDays,
        assigned: 0,
        accredited: 0
      })
    );
    const published = courses.filter((course) => course.status === "PUBLISHED");
    const seen = new Set<string>();
    const people: ServiceStatsPerson[] = [];

    for (const assignment of service.assignments) {
      if (seen.has(assignment.userId)) {
        continue;
      }
      seen.add(assignment.userId);
      const position = assignment.position ?? assignment.user.jobProfile?.name ?? null;
      const person: ServiceStatsPerson = {
        userId: assignment.userId,
        position,
        startedAt: assignment.startedAt,
        required: [],
        accredited: [],
        missing: [],
        ready: false
      };
      for (const course of published) {
        if (!courseAppliesTo(course.positions, position)) {
          continue;
        }
        const enrollment = byKey.get(`${assignment.userId}:${course.courseId}`);
        person.required.push(course.courseId);
        course.assigned += 1;
        if (enrollment && isAccredited(enrollment, now)) {
          person.accredited.push(course.courseId);
          course.accredited += 1;
        } else {
          person.missing.push({
            courseId: course.courseId,
            status: enrollment ? trainingStatus(enrollment, now) : null,
            dueAt: enrollment?.expiresAt ?? null,
            overdue: enrollment ? isOverdue(enrollment, now) : false
          });
        }
      }
      person.ready = person.required.length > 0 && person.missing.length === 0;
      people.push(person);
    }

    const orders = courses.filter((course) => course.kind === "SITE_ORDERS" && course.status !== "ARCHIVED");
    result.set(service.id, {
      id: service.id,
      clientId: service.clientId,
      people,
      courses,
      assigned: people.reduce((sum, person) => sum + person.required.length, 0),
      accredited: people.reduce((sum, person) => sum + person.accredited.length, 0),
      ready: people.filter((person) => person.ready).length,
      siteOrders: orders.some((course) => course.status === "PUBLISHED") ? "PUBLISHED" : orders.length > 0 ? "DRAFT" : "MISSING"
    });
  }
  return result;
}

/** Junta varios servicios (los de un cliente) sin contar dos veces a la misma persona con el mismo curso. */
export function mergeServices(services: ServiceStats[]): Counts & { people: number; ready: number } {
  const required = new Set<string>();
  const accredited = new Set<string>();
  const pending = new Set<string>();
  const people = new Set<string>();
  for (const service of services) {
    for (const person of service.people) {
      people.add(person.userId);
      person.required.forEach((courseId) => required.add(`${person.userId}:${courseId}`));
      person.accredited.forEach((courseId) => accredited.add(`${person.userId}:${courseId}`));
      if (!person.ready) {
        pending.add(person.userId);
      }
    }
  }
  return {
    assigned: required.size,
    accredited: accredited.size,
    people: people.size,
    ready: people.size - pending.size
  };
}
