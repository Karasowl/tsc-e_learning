/** Reporte interno de capacitación, en pantalla y en Excel, con los mismos filtros. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AssignmentRow, TrainingReport, TrainingStatus } from "../contract.js";
import { assignmentWhere } from "../lib/assignment-filters.js";
import { logAdminAction } from "../lib/audit.js";
import { authorize, type AuthContext } from "../lib/auth.js";
import { countAll, toCompliance } from "../lib/compliance.js";
import { assertDayOrder, dayFilter, fromDay, toDay } from "../lib/day-range.js";
import { sendExcel, type ExcelColumn, type ExcelFact } from "../lib/excel.js";
import { pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { averageScore } from "../lib/person-progress.js";
import { courseScope, enrollmentScope, serviceScope } from "../lib/scope.js";
import { getSettings } from "../lib/settings.js";
import { plural } from "../lib/text.js";
import { formatLongDate, localDayKey } from "../lib/time.js";
import { TRAINING_STATUSES, TRAINING_STATUS_LABEL, trainingStatusWhere } from "../lib/training-status.js";
import { assignmentRow, assignmentSelect } from "../lib/views.js";

const idFilter = z.string().max(60).optional();
const filters = z.object({
  search: z.string().trim().max(120).optional(),
  courseId: idFilter,
  serviceId: idFilter,
  clientId: idFilter,
  teacherId: idFilter,
  status: z.enum(TRAINING_STATUSES).optional(),
  from: fromDay.optional(),
  to: toDay.optional()
});
type Filters = z.output<typeof filters>;

const order: Prisma.EnrollmentOrderByWithRelationInput[] = [
  { user: { displayName: "asc" } },
  { course: { title: "asc" } },
  { id: "asc" }
];

/**
 * Lo que entra al reporte, sin contar el filtro de estado: lo mismo que la lista de
 * asignaciones, más quién imparte el curso y las fechas.
 *
 * La fecha de una asignación es la del día que se acreditó y, mientras siga abierta, la del
 * día que se asignó o se renovó. Así un mes junta lo que se logró y lo que se empezó en él.
 */
async function reportWhere(auth: AuthContext, query: Filters, now: Date): Promise<Prisma.EnrollmentWhereInput> {
  const { search, courseId, serviceId, clientId, teacherId } = query;
  const dates = dayFilter(query);
  return {
    AND: [
      await assignmentWhere(auth, { search, courseId, serviceId, clientId }, now),
      teacherId ? { course: { teacherId } } : {},
      dates ? { OR: [{ completedAt: dates }, { completedAt: null, enrolledAt: dates }] } : {}
    ]
  };
}

const withStatus = (where: Prisma.EnrollmentWhereInput, status: TrainingStatus | undefined, now: Date) =>
  status ? { AND: [where, trainingStatusWhere(status, now)] } : where;

type Totals = Pick<TrainingReport, "summary" | "counts"> & { total: number };

/** Los números de arriba, siempre de lo mismo que enseña la lista. */
async function reportTotals(where: Prisma.EnrollmentWhereInput, status: TrainingStatus | undefined, now: Date): Promise<Totals> {
  const filtered = withStatus(where, status, now);
  const counts: TrainingReport["counts"] = {
    NOT_STARTED: 0,
    IN_PROGRESS: 0,
    WAITING_SESSION: 0,
    REINFORCEMENT: 0,
    OVERDUE: 0,
    COMPLETED: 0,
    EXPIRED: 0,
    SUSPENDED: 0
  };
  const [totals, score, settings] = await Promise.all([
    countAll(filtered, now),
    averageScore(filtered),
    getSettings(),
    ...TRAINING_STATUSES.map(async (item) => {
      counts[item] = await getPrisma().enrollment.count({ where: withStatus(where, item, now) });
    })
  ]);
  const { people, assigned, enrolled, overdue, reinforcement } = totals;
  return {
    summary: { ...toCompliance(totals, settings.light), people, ahead: enrolled - assigned, overdue, reinforcement, averageScore: score },
    counts,
    total: status ? counts[status] : TRAINING_STATUSES.reduce((sum, item) => sum + counts[item], 0)
  };
}

// ---------------------------------------------------------------------------
// Excel
// ---------------------------------------------------------------------------

const BATCH = 500;

type ExportRow = AssignmentRow & { certificate: { folio: string; state: string } | null };

const date = (value: string | null) => (value ? new Date(value) : null);

const COLUMNS: ExcelColumn<ExportRow>[] = [
  { label: "Colaborador", width: 32, value: (row) => row.person.name },
  { label: "Número de empleado", width: 22, value: (row) => row.person.employeeCode },
  { label: "Puesto", width: 24, value: (row) => row.person.jobTitle },
  { label: "Cliente", width: 26, value: (row) => row.service?.clientName ?? null },
  { label: "Servicio", width: 28, value: (row) => row.service?.name ?? null },
  { label: "Curso", width: 40, value: (row) => row.course.title },
  { label: "Estado", width: 28, value: (row) => TRAINING_STATUS_LABEL[row.status] },
  { label: "Avance", width: 12, kind: "percent", value: (row) => row.progressPercent },
  // La de acreditación y, si no ha acreditado, la de su último intento.
  { label: "Calificación", width: 15, kind: "percent", value: (row) => row.scorePercent ?? row.lastScorePercent },
  { label: "Asignado", width: 14, kind: "date", value: (row) => date(row.assignedAt) },
  { label: "Capacitación en sitio", width: 23, kind: "date", value: (row) => date(row.trainedAt) },
  { label: "Fecha límite", width: 15, kind: "date", value: (row) => date(row.dueAt) },
  { label: "Acreditado", width: 14, kind: "date", value: (row) => date(row.completedAt) },
  { label: "Vigente hasta", width: 16, kind: "date", value: (row) => date(row.accreditedUntil) },
  { label: "Folio de constancia", width: 26, value: (row) => row.certificate?.folio ?? null },
  { label: "Constancia", width: 14, value: (row) => row.certificate?.state ?? null },
  { label: "Última actividad", width: 18, kind: "date", value: (row) => date(row.lastActivityAt) }
];

/** Los renglones de 500 en 500, en el orden en que se pidieron. */
async function* exportRows(ids: string[], now: Date): AsyncGenerator<ExportRow> {
  const prisma = getPrisma();
  for (let start = 0; start < ids.length; start += BATCH) {
    const batch = ids.slice(start, start + BATCH);
    const rows = await prisma.enrollment.findMany({ where: { id: { in: batch } }, select: assignmentSelect });
    // La última de cada persona en cada curso, para que una revocada no pase por vigente.
    const certificates = await prisma.certificate.findMany({
      where: { userId: { in: rows.map((row) => row.user.id) }, courseId: { in: rows.map((row) => row.course.id) } },
      orderBy: [{ cycle: "desc" }, { issuedAt: "desc" }],
      distinct: ["userId", "courseId"],
      select: { userId: true, courseId: true, folio: true, status: true, validUntil: true }
    });
    const certificateOf = new Map(certificates.map((item) => [`${item.userId}:${item.courseId}`, item]));
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const id of batch) {
      const row = byId.get(id);
      if (row) {
        const mine = certificateOf.get(`${row.user.id}:${row.course.id}`);
        const state = mine?.status === "REVOKED" ? "Revocada" : mine?.validUntil && mine.validUntil < now ? "Vencida" : "Vigente";
        yield { ...assignmentRow(row, now), certificate: mine ? { folio: mine.folio, state } : null };
      }
    }
  }
}

/** Los filtros en palabras, para la hoja de resumen y la bitácora. */
async function filterFacts(auth: AuthContext, query: Filters): Promise<ExcelFact[]> {
  const prisma = getPrisma();
  const known = { OR: [courseScope(auth), { enrollments: { some: enrollmentScope(auth) } }] } satisfies Prisma.CourseWhereInput;
  const [course, service, client, teacher] = await Promise.all([
    query.courseId ? prisma.course.findFirst({ where: { AND: [{ id: query.courseId }, known] }, select: { title: true } }) : null,
    query.serviceId
      ? prisma.service.findFirst({ where: { AND: [{ id: query.serviceId }, serviceScope(auth)] }, select: { name: true } })
      : null,
    query.clientId
      ? prisma.client.findFirst({ where: { id: query.clientId, services: { some: serviceScope(auth) } }, select: { name: true } })
      : null,
    query.teacherId
      ? prisma.user.findFirst({ where: { id: query.teacherId, authoredCourses: { some: known } }, select: { displayName: true } })
      : null
  ]);
  const facts = [
    { label: "Búsqueda", value: query.search },
    { label: "Curso", value: course?.title },
    { label: "Cliente", value: client?.name },
    { label: "Servicio", value: service?.name },
    { label: "Instructor", value: teacher?.displayName },
    { label: "Estado", value: query.status && TRAINING_STATUS_LABEL[query.status] },
    { label: "Desde", value: query.from && formatLongDate(query.from) },
    { label: "Hasta", value: query.to && formatLongDate(query.to) }
  ];
  return facts.flatMap(({ label, value }) => (value ? [{ label, value }] : []));
}

function summaryFacts({ summary, counts }: Totals, applied: ExcelFact[], status: TrainingStatus | undefined, now: Date): ExcelFact[] {
  return [
    { label: "Reporte de capacitación", value: `Al ${formatLongDate(now)}` },
    ...(applied.length > 0 ? applied : [{ label: "Filtros", value: "Ninguno" }]),
    { label: "Colaboradores", value: summary.people, kind: "number" },
    { label: "Cursos asignados", value: summary.assigned, kind: "number" },
    { label: "Acreditados y vigentes", value: summary.accredited, kind: "number" },
    { label: "Cumplimiento", value: summary.percent, kind: "percent" },
    ...(summary.ahead > 0 ? [{ label: "Los adelantan por su cuenta", value: summary.ahead, kind: "number" } satisfies ExcelFact] : []),
    { label: "Calificación promedio", value: summary.averageScore, kind: "percent" },
    // Con un solo estado en el archivo, contar los demás confundiría.
    ...(status ? [] : TRAINING_STATUSES).map(
      (item): ExcelFact => ({ label: `Estado: ${TRAINING_STATUS_LABEL[item]}`, value: counts[item], kind: "number" })
    ),
    {
      label: "Cómo se cuenta",
      value:
        "El cumplimiento son los cursos acreditados y vigentes entre los asignados. No cuenta lo que está en pausa, a quien ya se dio de baja ni lo que alguien adelanta por su cuenta mientras no lo acredite."
    }
  ];
}

export async function registerReportRoutes(server: FastifyInstance) {
  server.get("/reports/training", async (request): Promise<TrainingReport> => {
    const auth = await authorize(request, "PEOPLE_VIEW");
    const query = parse(filters.extend(pageQuery.shape), request.query);
    assertDayOrder(query);
    const now = new Date();
    const where = await reportWhere(auth, query, now);
    const [{ total, ...totals }, rows] = await Promise.all([
      reportTotals(where, query.status, now),
      getPrisma().enrollment.findMany({
        where: withStatus(where, query.status, now),
        orderBy: order,
        ...pageArgs(query),
        select: assignmentSelect
      })
    ]);
    return { ...pageResult(rows.map((row) => assignmentRow(row, now)), total, query), ...totals };
  });

  server.get("/reports/training/export.xlsx", { compress: false }, async (request, reply) => {
    const auth = await authorize(request, "PEOPLE_VIEW");
    const query = parse(filters, request.query);
    assertDayOrder(query);
    const now = new Date();
    const where = await reportWhere(auth, query, now);
    const [totals, applied, rows] = await Promise.all([
      reportTotals(where, query.status, now),
      filterFacts(auth, query),
      getPrisma().enrollment.findMany({ where: withStatus(where, query.status, now), orderBy: order, select: { id: true } })
    ]);
    await logAdminAction({
      actorId: auth.userId,
      action: "REPORT_EXPORTED",
      summary: [
        `Descargó el reporte de capacitación con ${plural(rows.length, "renglón", "renglones")}.`,
        ...applied.map(({ label, value }) => `${label}: ${String(value)}.`)
      ].join(" "),
      logger: request.log
    });
    return sendExcel(request, reply, `Reporte de capacitación ${localDayKey(now)}.xlsx`, async (file) => {
      await file.table("Capacitación", COLUMNS, exportRows(rows.map((row) => row.id), now));
      file.facts("Resumen", summaryFacts(totals, applied, query.status, now));
    });
  });
}
