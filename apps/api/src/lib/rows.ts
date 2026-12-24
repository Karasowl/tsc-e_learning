/**
 * Renglones de listas que salen en más de una pantalla (la lista y el tablero): cursos,
 * servicios y clientes, cada uno con su cumplimiento ya contado.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { ClientReportData, ClientReportRow, ClientRow, CourseAdminRow, ServiceRow } from "../contract.js";
import { assetLinkSelect, optionalAssetUrl } from "./asset-urls.js";
import type { AuthContext } from "./auth.js";
import { countBy, countsOf, mergeServices, serviceStats, toCompliance } from "./compliance.js";
import { courseChecklists, pendingCount } from "./course-check.js";
import { canEditCourse } from "./scope.js";
import { getSettings } from "./settings.js";
import { courseRef, courseSelect, iso, isoOrNull, personRef, personRefOrNull, personSelect } from "./views.js";

// ---------------------------------------------------------------------------
// Cursos, como los ve quien los arma o administra
// ---------------------------------------------------------------------------

export async function courseAdminRows(
  auth: AuthContext,
  input: {
    where: Prisma.CourseWhereInput;
    now: Date;
    orderBy?: Prisma.CourseOrderByWithRelationInput[];
    skip?: number;
    take?: number;
  }
): Promise<CourseAdminRow[]> {
  const prisma = getPrisma();
  const courses = await prisma.course.findMany({
    where: input.where,
    orderBy: input.orderBy ?? [{ updatedAt: "desc" }, { id: "asc" }],
    ...(input.skip === undefined ? {} : { skip: input.skip }),
    ...(input.take === undefined ? {} : { take: input.take }),
    select: {
      ...courseSelect,
      status: true,
      version: true,
      updatedAt: true,
      reviewRequestedAt: true,
      teacherId: true,
      teacher: { select: personSelect },
      thumbnailAsset: { select: assetLinkSelect },
      serviceCourses: {
        where: { service: { status: "ACTIVE" } },
        orderBy: { createdAt: "asc" },
        select: { service: { select: { name: true } } }
      },
      quizzes: {
        where: { status: { not: "ARCHIVED" } },
        select: { _count: { select: { questions: { where: { archivedAt: null } } } } }
      },
      _count: { select: { lessons: true } }
    }
  });
  const ids = courses.map((course) => course.id);
  const [counts, checklists, settings] = await Promise.all([
    countBy("courseId", { courseId: { in: ids } }, input.now),
    courseChecklists(ids),
    getSettings()
  ]);
  return courses.map((course) => {
    const mine = countsOf(counts, course.id);
    return {
      ...courseRef(course),
      status: course.status,
      coverUrl: optionalAssetUrl(course.thumbnailAsset),
      teacher: personRefOrNull(course.teacher),
      version: course.version,
      updatedAt: iso(course.updatedAt),
      lessons: course._count.lessons,
      questions: course.quizzes.reduce((sum, quiz) => sum + quiz._count.questions, 0),
      people: mine.assigned,
      compliance: toCompliance(mine, settings.light),
      serviceNames: course.serviceCourses.map((item) => item.service.name),
      pending: pendingCount(checklists.get(course.id)),
      reviewRequestedAt: isoOrNull(course.reviewRequestedAt),
      canEdit: canEditCourse(auth, course)
    };
  });
}

// ---------------------------------------------------------------------------
// Servicios y clientes
// ---------------------------------------------------------------------------

export async function serviceRows(where: Prisma.ServiceWhereInput, now: Date): Promise<ServiceRow[]> {
  const services = await getPrisma().service.findMany({
    where,
    orderBy: [{ status: "asc" }, { name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      address: true,
      city: true,
      serviceLine: true,
      notes: true,
      status: true,
      client: { select: { id: true, name: true } },
      managers: { orderBy: { createdAt: "asc" }, select: { user: { select: personSelect } } }
    }
  });
  const [stats, settings] = await Promise.all([
    serviceStats({ id: { in: services.map((service) => service.id) } }, now),
    getSettings()
  ]);
  return services.map(({ managers, ...service }) => {
    const mine = stats.get(service.id)!;
    return {
      ...service,
      managers: managers.map((item) => personRef(item.user)),
      people: mine.people.length,
      ready: mine.ready,
      siteOrders: mine.siteOrders,
      compliance: toCompliance(mine, settings.light)
    };
  });
}

/** Cada cliente con lo que suman sus servicios activos. `services` recorta cuáles se cuentan. */
export async function clientRows(
  where: Prisma.ClientWhereInput,
  now: Date,
  services: Prisma.ServiceWhereInput = {}
): Promise<ClientRow[]> {
  const clients = await getPrisma().client.findMany({
    where,
    orderBy: [{ status: "asc" }, { name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      contactName: true,
      contactEmail: true,
      contactPhone: true,
      notes: true,
      status: true,
      reports: { where: { sentAt: { not: null } }, orderBy: { sentAt: "desc" }, take: 1, select: { sentAt: true } }
    }
  });
  const [stats, settings] = await Promise.all([
    serviceStats({ AND: [{ status: "ACTIVE", clientId: { in: clients.map((client) => client.id) } }, services] }, now),
    getSettings()
  ]);
  return clients.map(({ reports, ...client }) => {
    const mine = [...stats.values()].filter((service) => service.clientId === client.id);
    const total = mergeServices(mine);
    return {
      ...client,
      services: mine.length,
      people: total.people,
      compliance: toCompliance(total, settings.light),
      lastReportAt: isoOrNull(reports[0]?.sentAt)
    };
  });
}

// ---------------------------------------------------------------------------
// Reportes para clientes
// ---------------------------------------------------------------------------

export const clientReportSelect = {
  id: true,
  title: true,
  periodFrom: true,
  periodTo: true,
  createdAt: true,
  sentAt: true,
  sentVia: true,
  data: true,
  client: { select: { name: true } },
  service: { select: { name: true } },
  createdBy: { select: { displayName: true } }
} satisfies Prisma.ClientReportSelect;

export function clientReportRow(row: Prisma.ClientReportGetPayload<{ select: typeof clientReportSelect }>): ClientReportRow {
  // Lo que dice el reporte es lo que se congeló al hacerlo, no los nombres de hoy.
  const data = row.data as unknown as Partial<ClientReportData>;
  return {
    id: row.id,
    title: row.title,
    clientName: data.clientName ?? row.client?.name ?? null,
    serviceName: row.service?.name ?? null,
    from: iso(row.periodFrom),
    to: iso(row.periodTo),
    createdAt: iso(row.createdAt),
    createdByName: row.createdBy?.displayName ?? null,
    sentAt: isoOrNull(row.sentAt),
    sentVia: row.sentVia,
    percent: data.summary?.compliance.percent ?? null,
    light: data.summary?.compliance.light ?? "NONE"
  };
}
