/**
 * De qué se arma un reporte para un cliente: quién trabajó en sus servicios durante el
 * periodo, qué cursos contaban para cada quien y cuáles tenía vigentes al terminar.
 */
import type { CertificateStatus, CourseStatus, Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { ClientReportOptions, CourseRef } from "../contract.js";
import { accreditedOn, type Accreditation } from "./accredited-on.js";
import { isAdmin, type AuthContext } from "./auth.js";
import { courseAppliesTo } from "./compliance.js";
import { badRequest, notFound } from "./http.js";
import { courseScope, seesAllCourses, serviceScope } from "./scope.js";
import { trainingFactsSelect, type TrainingFacts } from "./training-status.js";
import { courseRef, courseSelect } from "./views.js";

export type ReportRequest = {
  clientId: string | null;
  serviceId: string | null;
  /** Vacío: los que piden los servicios. */
  courseIds: string[];
  title: string;
  from: Date;
  to: Date;
  intro: string | null;
  plan: string | null;
  options: ClientReportOptions;
};

export type ReportPerson = {
  id: string;
  name: string;
  /** Dónde trabajó en esas fechas. Primero donde sigue y lo más reciente. */
  stays: Array<{
    serviceId: string;
    serviceName: string;
    /** El puesto que decide qué cursos se le piden. */
    position: string | null;
    /** El que se enseña. */
    title: string | null;
    startedAt: Date;
    endedAt: Date | null;
  }>;
};

export type ReportCourse = CourseRef & {
  status: CourseStatus;
  givesCertificate: boolean;
  validityMonths: number | null;
  /** Qué servicios lo piden, a qué puestos y desde cuándo. */
  asks: Array<{ serviceId: string; positions: string[]; since: Date }>;
};

export type ReportCertificate = {
  userId: string;
  courseId: string;
  cycle: number;
  status: CertificateStatus;
  folio: string;
  issuedAt: Date;
  validUntil: Date | null;
  scorePercent: Prisma.Decimal | null;
  snapshot: Prisma.JsonValue;
};

/** Un curso que cuenta para una persona. */
export type ReportPair = {
  person: ReportPerson;
  course: ReportCourse;
  enrollment: TrainingFacts | undefined;
  /** Con qué lo tenía vigente al terminar el periodo. */
  accreditation: Accreditation | null;
  /** Vigente y con su constancia en orden: una revocada no cuenta. */
  accredited: boolean;
  /** Tiene constancia de este curso, de la fecha que sea. */
  hasCertificate: boolean;
  /** Las que se le emitieron en el periodo y siguen siendo válidas. */
  certificates: ReportCertificate[];
};

export type ReportFacts = {
  services: Service[];
  /** Hasta cuándo se cuenta: el final del periodo, o ahora si todavía no termina. */
  cutoff: Date;
  people: ReportPerson[];
  courses: ReportCourse[];
  pairs: ReportPair[];
  /** Se escogieron cursos y los servicios piden otros más. */
  partial: boolean;
};

export function groupBy<Item>(items: Item[], key: (item: Item) => string): Map<string, Item[]> {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) {
      group.push(item);
    } else {
      groups.set(key(item), [item]);
    }
  }
  return groups;
}

const reportCourseSelect = {
  ...courseSelect,
  status: true,
  publishedAt: true,
  certificateEnabled: true,
  certificateValidityMonths: true
} satisfies Prisma.CourseSelect;

const toCourse = (course: Prisma.CourseGetPayload<{ select: typeof reportCourseSelect }>): ReportCourse => ({
  ...courseRef(course),
  status: course.status,
  givesCertificate: course.certificateEnabled,
  validityMonths: course.certificateValidityMonths,
  asks: []
});

async function findServices(auth: AuthContext, request: ReportRequest, cutoff: Date) {
  const { clientId, serviceId, from, options } = request;
  const prisma = getPrisma();
  const services = await prisma.service.findMany({
    where: {
      AND: [
        serviceScope(auth),
        clientId ? { clientId } : {},
        // Un servicio archivado solo entra si lo piden a él.
        serviceId ? { id: serviceId } : { status: "ACTIVE" }
      ]
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      client: { select: { id: true, name: true } },
      courses: {
        orderBy: { createdAt: "asc" },
        select: { createdAt: true, positions: true, course: { select: reportCourseSelect } }
      },
      assignments: {
        where: {
          startedAt: { lte: cutoff },
          ...(options.activeOnly ? { endedAt: null } : { OR: [{ endedAt: null }, { endedAt: { gte: from } }] }),
          // Dada de baja y sin fecha de salida: no se sabe hasta cuándo trabajó ahí.
          NOT: { endedAt: null, user: { status: "DISABLED" } }
        },
        orderBy: { startedAt: "desc" },
        select: {
          userId: true,
          position: true,
          startedAt: true,
          endedAt: true,
          user: { select: { displayName: true, jobTitle: true, jobProfile: { select: { name: true } } } }
        }
      }
    }
  });
  if (services.length > 0) {
    return services;
  }
  if (serviceId || !clientId) {
    throw notFound("No encontramos ese servicio.");
  }
  // A un instructor no se le dice que existe un cliente donde no lleva nada.
  const client = isAdmin(auth) ? await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } }) : null;
  throw client
    ? badRequest("Este cliente no tiene servicios activos. Agrégale uno antes de preparar su reporte.", {
        clientId: "No tiene servicios activos."
      })
    : notFound("No encontramos a ese cliente.");
}
type Service = Awaited<ReturnType<typeof findServices>>[number];

function peopleOf(services: Service[]): ReportPerson[] {
  const people = new Map<string, ReportPerson>();
  for (const service of services) {
    for (const { userId, user, position, startedAt, endedAt } of service.assignments) {
      const person = people.get(userId) ?? { id: userId, name: user.displayName, stays: [] };
      people.set(userId, person);
      // Si salió y volvió al mismo servicio, vale lo último.
      if (!person.stays.some((stay) => stay.serviceId === service.id)) {
        const role = position ?? user.jobProfile?.name ?? null;
        person.stays.push({
          serviceId: service.id,
          serviceName: service.name,
          position: role,
          title: role ?? user.jobTitle,
          startedAt,
          endedAt
        });
      }
    }
  }
  for (const { stays } of people.values()) {
    stays.sort((a, b) => Number(a.endedAt !== null) - Number(b.endedAt !== null) || b.startedAt.getTime() - a.startedAt.getTime());
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name, "es") || a.id.localeCompare(b.id));
}

/** Los publicados que piden los servicios o, si se escogieron, esos. */
async function findCourses(
  auth: AuthContext,
  request: ReportRequest,
  services: Service[]
): Promise<{ courses: ReportCourse[]; partial: boolean }> {
  const asked = new Map<string, ReportCourse>();
  for (const service of services) {
    for (const { course, positions, createdAt } of service.courses) {
      const item = asked.get(course.id) ?? toCourse(course);
      // Antes de publicarse nadie lo podía tomar, aunque el servicio ya lo tuviera en su lista.
      const since = course.publishedAt && course.publishedAt > createdAt ? course.publishedAt : createdAt;
      item.asks.push({ serviceId: service.id, positions, since });
      asked.set(course.id, item);
    }
  }
  const published = [...asked.values()].filter((course) => course.status === "PUBLISHED");
  if (request.courseIds.length === 0) {
    return { courses: published, partial: false };
  }
  const chosen = await getPrisma().course.findMany({
    where: {
      id: { in: request.courseIds },
      // El alcance de quien ve todos está vacío, y dentro de un OR un filtro vacío no cuenta.
      ...(seesAllCourses(auth) ? {} : { OR: [courseScope(auth), { id: { in: [...asked.keys()] } }] })
    },
    orderBy: [{ title: "asc" }, { id: "asc" }],
    select: reportCourseSelect
  });
  if (chosen.length < request.courseIds.length) {
    throw badRequest("Uno de los cursos ya no existe. Vuelve a escogerlos.", { courseIds: "Vuelve a escogerlos." });
  }
  return {
    courses: chosen.map((course) => asked.get(course.id) ?? toCourse(course)),
    partial: published.some((course) => !request.courseIds.includes(course.id))
  };
}

/**
 * Si un curso cuenta para una persona. Cuenta cuando su servicio se lo pedía por su puesto
 * antes de terminar el periodo y antes de que saliera. Si lo empezó a pedir después, solo
 * para quien ya lo tenía. Uno escogido a mano cuenta para quien lo tenga.
 */
function counts(person: ReportPerson, course: ReportCourse, input: { had: boolean; chosen: boolean; cutoff: Date }): boolean {
  if (input.had && input.chosen) {
    return true;
  }
  return person.stays.some((stay) =>
    course.asks.some(
      (ask) =>
        ask.serviceId === stay.serviceId &&
        courseAppliesTo(ask.positions, stay.position) &&
        (input.had || (ask.since <= input.cutoff && (stay.endedAt === null || ask.since <= stay.endedAt)))
    )
  );
}

const pairKey = (item: { userId: string; courseId: string }) => `${item.userId}:${item.courseId}`;

export async function reportFacts(auth: AuthContext, request: ReportRequest, now: Date): Promise<ReportFacts> {
  const prisma = getPrisma();
  const cutoff = request.to < now ? request.to : now;
  const services = await findServices(auth, request, cutoff);
  const people = peopleOf(services);
  const { courses, partial } = await findCourses(auth, request, services);

  const where = { userId: { in: people.map((person) => person.id) }, courseId: { in: courses.map((course) => course.id) } };
  const [enrollments, cycles, certificates] = await Promise.all([
    prisma.enrollment.findMany({
      where,
      select: { ...trainingFactsSelect, userId: true, courseId: true, cycle: true, enrolledAt: true, completedAt: true, scorePercent: true }
    }),
    prisma.enrollmentCycle.findMany({ where, select: { userId: true, courseId: true, cycle: true, completedAt: true, scorePercent: true } }),
    prisma.certificate.findMany({
      where,
      orderBy: [{ issuedAt: "desc" }, { id: "asc" }],
      select: {
        userId: true,
        courseId: true,
        cycle: true,
        status: true,
        folio: true,
        issuedAt: true,
        validUntil: true,
        scorePercent: true,
        snapshot: true
      }
    })
  ]);
  const enrollmentOf = new Map(enrollments.map((item) => [pairKey(item), item]));
  const cyclesOf = groupBy(cycles, pairKey);
  const certificatesOf = groupBy(certificates, pairKey);

  const pairs: ReportPair[] = [];
  for (const person of people) {
    for (const course of courses) {
      const key = pairKey({ userId: person.id, courseId: course.id });
      const enrollment = enrollmentOf.get(key);
      const past = cyclesOf.get(key) ?? [];
      const papers = certificatesOf.get(key) ?? [];
      const accreditation = accreditedOn(
        { enrollment, cycles: past, certificates: papers, validityMonths: course.validityMonths },
        cutoff
      );
      const assigned =
        enrollment !== undefined && enrollment.status !== "SUSPENDED" && (enrollment.enrolledAt <= cutoff || past.length > 0);
      if (!counts(person, course, { had: assigned || accreditation !== null, chosen: request.courseIds.length > 0, cutoff })) {
        continue;
      }
      const valid = papers.filter((item) => item.status === "ISSUED");
      pairs.push({
        person,
        course,
        enrollment,
        accreditation,
        accredited: accreditation !== null && !accreditation.revoked,
        hasCertificate: valid.length > 0,
        certificates: valid.filter((item) => item.issuedAt >= request.from && item.issuedAt <= cutoff)
      });
    }
  }
  return { services, cutoff, people, courses, pairs, partial };
}
