/**
 * Reportes para clientes: verlo antes de guardar, guardarlo con sus números fijos, bajarlo
 * en PDF o Excel y anotar cuándo se mandó.
 */
import { isDeepStrictEqual } from "node:util";
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { ClientReportData, ClientReportDetail, ClientReportInput, ClientReportRow, Ok, Page } from "../contract.js";
import { logAdminAction, type AuditActionName } from "../lib/audit.js";
import { authorize, isAdmin, type AuthContext } from "../lib/auth.js";
import { buildClientReport } from "../lib/client-report-data.js";
import { writeClientReport } from "../lib/client-report-excel.js";
import type { ReportRequest } from "../lib/client-report-facts.js";
import { clientReportPdf } from "../lib/client-report-pdf.js";
import { messageText, periodText } from "../lib/client-report-text.js";
import { assertDayOrder, fromDay, toDay } from "../lib/day-range.js";
import { attachment } from "../lib/downloads.js";
import { sendExcel } from "../lib/excel.js";
import { badRequest, forbidden, idParams, notFound, optionalText, pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { transaction } from "../lib/notify.js";
import { clientReportRow, clientReportSelect } from "../lib/rows.js";
import { serviceScope } from "../lib/scope.js";
import { listText, whatsappUrl } from "../lib/text.js";
import { formatLongDate, localDayKey } from "../lib/time.js";
import { iso } from "../lib/views.js";

const id = z.string().max(60);
const optionalId = id.nullish().transform((value) => value || null);

const reportInput = z.object({
  clientId: optionalId,
  serviceId: optionalId,
  courseIds: z
    .array(id)
    .max(100)
    .default([])
    .transform((ids) => [...new Set(ids)]),
  title: z.string().trim().min(1).max(120),
  from: fromDay,
  to: toDay,
  intro: optionalText(1500).transform((value) => value ?? null),
  plan: optionalText(1500).transform((value) => value ?? null),
  options: z.object({
    summary: z.boolean(),
    courses: z.boolean(),
    people: z.boolean(),
    scores: z.boolean(),
    certificates: z.boolean(),
    topics: z.boolean(),
    sessions: z.boolean(),
    pending: z.boolean(),
    pendingNames: z.boolean(),
    activeOnly: z.boolean()
  })
});

function readRequest(body: unknown, now: Date): ReportRequest {
  const request = parse(reportInput, body);
  if (!request.clientId && !request.serviceId) {
    throw badRequest("Elige de qué cliente o servicio es el reporte.", { clientId: "Elige un cliente o un servicio." });
  }
  assertDayOrder(request);
  if (request.from > now) {
    throw badRequest("Ese periodo todavía no empieza.", { from: "Elige una fecha que ya haya pasado." });
  }
  return request;
}

/** Lo que se pidió, como lo dice el contrato, para poder repetirlo o corregirlo. */
const toInput = ({ from, to, ...request }: ReportRequest): ClientReportInput => ({ ...request, from: iso(from), to: iso(to) });

/**
 * Administración ve todos. Un instructor, los de los servicios que lleva y los que él hizo
 * de un cliente completo, mientras siga llevando algo de ese cliente.
 */
function reportScope(auth: AuthContext): Prisma.ClientReportWhereInput {
  const services = serviceScope(auth);
  return isAdmin(auth)
    ? {}
    : { OR: [{ service: services }, { serviceId: null, createdById: auth.userId, client: { services: { some: services } } }] };
}

const NOT_FOUND = "No encontramos ese reporte.";

async function findVisible(auth: AuthContext, reportId: string) {
  const row = await getPrisma().clientReport.findFirst({
    where: { AND: [{ id: reportId }, reportScope(auth)] },
    select: {
      ...clientReportSelect,
      createdById: true,
      options: true,
      client: { select: { name: true, contactPhone: true } }
    }
  });
  // Las dos columnas las escribe solo esta ruta, con estas mismas formas.
  return row && { row, input: row.options as ClientReportInput, data: row.data as ClientReportData };
}
type Report = NonNullable<Awaited<ReturnType<typeof findVisible>>>;

async function findReport(auth: AuthContext, reportId: string): Promise<Report> {
  const report = await findVisible(auth, reportId);
  if (!report) {
    throw notFound(NOT_FOUND);
  }
  return report;
}

function toDetail({ row, input, data }: Report): ClientReportDetail {
  const message = messageText(data);
  return { ...clientReportRow(row), input, data, message, whatsappUrl: whatsappUrl(row.client?.contactPhone, message) };
}

/** "Reporte de noviembre" de Corporativo Altavista, del 1 al 30 de noviembre de 2026 */
const describe = (data: ClientReportData) =>
  `"${data.title}" de ${data.clientName ?? listText(data.serviceNames)}, ${periodText(new Date(data.from), new Date(data.to))}`;

const log = (request: FastifyRequest, auth: AuthContext, action: AuditActionName, reportId: string, summary: string) =>
  logAdminAction({ actorId: auth.userId, action, summary, targetType: "CLIENT_REPORT", targetId: reportId, logger: request.log });

/** Qué día se mandó. Si no se dice, hoy. Nunca antes de que el reporte existiera. */
function sentMoment(day: Date | undefined, createdAt: Date, now: Date): Date {
  if (!day || localDayKey(day) === localDayKey(now)) {
    return now;
  }
  if (day > now) {
    throw badRequest("Ese día todavía no llega.", { on: "Elige hoy o un día anterior." });
  }
  if (localDayKey(day) < localDayKey(createdAt)) {
    throw badRequest("Ese día el reporte todavía no existía.", { on: `Se hizo el ${formatLongDate(createdAt)}. Elige ese día o uno posterior.` });
  }
  return day < createdAt ? createdAt : day;
}

/** Dos toques al botón, o un reintento sin señal, en este tiempo son la misma petición. */
const REPEAT_MS = 2 * 60_000;

export async function registerClientReportRoutes(server: FastifyInstance) {
  server.post("/client-reports/preview", async (request): Promise<ClientReportData> => {
    const auth = await authorize(request, "CLIENT_REPORTS");
    const now = new Date();
    return (await buildClientReport(auth, readRequest(request.body, now), now)).data;
  });

  server.post("/client-reports", async (request, reply): Promise<ClientReportDetail> => {
    const auth = await authorize(request, "CLIENT_REPORTS");
    const now = new Date();
    const asked = readRequest(request.body, now);
    const { clientId, data } = await buildClientReport(auth, asked, now);
    const options = toInput(asked);
    const saved = await transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`client-report:${auth.userId}`}, 0))`;
      const recent = await tx.clientReport.findMany({
        where: { createdById: auth.userId, title: asked.title, createdAt: { gte: new Date(now.getTime() - REPEAT_MS) } },
        select: { id: true, options: true, data: true }
      });
      // Con los mismos números es el mismo reporte. Si algo cambió, es uno nuevo.
      const same = recent.find(
        (item) =>
          isDeepStrictEqual(item.options, options) &&
          isDeepStrictEqual({ ...(item.data as ClientReportData), generatedAt: data.generatedAt }, data)
      );
      const created = same
        ? null
        : await tx.clientReport.create({
            data: {
              clientId,
              serviceId: asked.serviceId,
              title: asked.title,
              periodFrom: asked.from,
              periodTo: asked.to,
              options,
              data,
              createdById: auth.userId
            },
            select: { id: true }
          });
      return { id: (same ?? created)!.id, isNew: created !== null };
    });
    if (saved.isNew) {
      await log(request, auth, "CLIENT_REPORT_CREATED", saved.id, `Preparó el reporte ${describe(data)}.`);
    }
    reply.code(201);
    return toDetail(await findReport(auth, saved.id));
  });

  server.get("/client-reports", async (request): Promise<Page<ClientReportRow>> => {
    const auth = await authorize(request, "CLIENT_REPORTS");
    const query = parse(pageQuery.extend({ clientId: id.optional(), serviceId: id.optional() }), request.query);
    const where: Prisma.ClientReportWhereInput = {
      AND: [
        reportScope(auth),
        query.clientId ? { clientId: query.clientId } : {},
        query.serviceId ? { serviceId: query.serviceId } : {}
      ]
    };
    const prisma = getPrisma();
    const [total, rows] = await Promise.all([
      prisma.clientReport.count({ where }),
      prisma.clientReport.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        ...pageArgs(query),
        select: clientReportSelect
      })
    ]);
    return pageResult(rows.map(clientReportRow), total, query);
  });

  server.get("/client-reports/:id", async (request): Promise<ClientReportDetail> => {
    const auth = await authorize(request, "CLIENT_REPORTS");
    return toDetail(await findReport(auth, parse(idParams, request.params).id));
  });

  server.put("/client-reports/:id/sent", async (request): Promise<ClientReportDetail> => {
    const auth = await authorize(request, "CLIENT_REPORTS");
    const params = parse(idParams, request.params);
    const { via, on } = parse(z.object({ via: z.string().trim().min(1).max(60), on: fromDay.optional() }), request.body);
    const { row, data } = await findReport(auth, params.id);
    const sentAt = sentMoment(on, row.createdAt, new Date());
    // La fecha es la de la primera vez. Repetirlo solo corrige por dónde fue, o el día si se dice otro.
    const moved = on !== undefined && row.sentAt !== null && localDayKey(sentAt) !== localDayKey(row.sentAt);
    const folios = (data.people ?? []).flatMap((person) => person.certificates.map((item) => item.folio));
    const { first, corrected } = await transaction(async (tx) => {
      const marked = await tx.clientReport.updateMany({ where: { id: row.id, sentAt: null }, data: { sentAt, sentVia: via } });
      const fixed = await tx.clientReport.updateMany({
        where: { id: row.id, OR: [{ sentVia: { not: via } }, ...(moved ? [{ sentAt: row.sentAt }] : [])] },
        data: { sentVia: via, ...(moved ? { sentAt } : {}) }
      });
      if (folios.length > 0 && (marked.count > 0 || (moved && fixed.count > 0))) {
        // Las que se compartieron con este reporte. Las que ya se habían compartido antes conservan su fecha.
        await tx.certificate.updateMany({
          where: { folio: { in: folios }, clientSharedAt: marked.count > 0 ? null : row.sentAt },
          data: { clientSharedAt: sentAt }
        });
      }
      return { first: marked.count > 0, corrected: fixed.count > 0 };
    });
    if (first) {
      const summary = `Marcó como enviado por ${via} el ${formatLongDate(sentAt)} el reporte ${describe(data)}.`;
      await log(request, auth, "CLIENT_REPORT_SENT", row.id, summary);
    } else if (corrected) {
      const how = (by: string | null, date: Date | null) => `${by ?? "sin anotar"}${date && moved ? ` el ${formatLongDate(date)}` : ""}`;
      const change = `antes ${how(row.sentVia, row.sentAt)}, ahora ${how(via, sentAt)}`;
      await log(request, auth, "CLIENT_REPORT_SENT", row.id, `Corrigió cómo se envió el reporte ${describe(data)}: ${change}.`);
    }
    return toDetail(await findReport(auth, row.id));
  });

  server.delete("/client-reports/:id", async (request): Promise<Ok> => {
    const auth = await authorize(request, "CLIENT_REPORTS");
    const params = parse(idParams, request.params);
    const report = await findVisible(auth, params.id);
    if (!report) {
      if ((await getPrisma().clientReport.count({ where: params })) > 0) {
        throw notFound(NOT_FOUND);
      }
      // Fue un doble toque o ya lo borró alguien más: ya no está, que es lo que se pidió.
      return { ok: true };
    }
    const { row, data } = report;
    if (!isAdmin(auth) && row.createdById !== auth.userId) {
      throw forbidden("Este reporte lo preparó otra persona. Pídele que lo elimine.");
    }
    const { count } = await getPrisma().clientReport.deleteMany({ where: params });
    if (count > 0) {
      const sent = row.sentAt ? ` Ya se había enviado el ${formatLongDate(row.sentAt)}.` : "";
      await log(request, auth, "CLIENT_REPORT_DELETED", row.id, `Eliminó el reporte ${describe(data)}.${sent}`);
    }
    return { ok: true };
  });

  server.get("/client-reports/:id/file.pdf", async (request, reply) => {
    const auth = await authorize(request, "CLIENT_REPORTS");
    const { row, data } = await findReport(auth, parse(idParams, request.params).id);
    const file = await clientReportPdf(data);
    await log(request, auth, "CLIENT_REPORT_DOWNLOADED", row.id, `Descargó en PDF el reporte ${describe(data)}.`);
    return reply.header("content-disposition", attachment(`${data.title}.pdf`)).type("application/pdf").send(file);
  });

  server.get("/client-reports/:id/file.xlsx", { compress: false }, async (request, reply) => {
    const auth = await authorize(request, "CLIENT_REPORTS");
    const { row, data } = await findReport(auth, parse(idParams, request.params).id);
    await log(request, auth, "CLIENT_REPORT_DOWNLOADED", row.id, `Descargó en Excel el reporte ${describe(data)}.`);
    return sendExcel(request, reply, `${data.title}.xlsx`, (file) => writeClientReport(file, data));
  });
}
