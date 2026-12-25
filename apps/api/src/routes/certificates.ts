/** Constancias: emitir, revocar, imprimir, entregar y verificar. Contrato, sección 10. */
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { CertificateCard, CertificateCheck, CertificateRow, CertificateService, CertificatesPage, PendingCertificate } from "../contract.js";
import { logAdminAction, type AuditActionName } from "../lib/audit.js";
import { authenticate, authorize, isAdmin, type AuthContext } from "../lib/auth.js";
import { checkCertificate } from "../lib/certificate-check.js";
import { sheetImage } from "../lib/certificate-image.js";
import { renderCertificates } from "../lib/certificate-pdf.js";
import {
  assertNoneRevoked,
  certificateScope,
  findCertificates,
  managedCertificates,
  pendingCertificates,
  printableCertificate,
  visibleCertificate
} from "../lib/certificate-queries.js";
import { certificateLabel, markStep, trackSummary, undoStep } from "../lib/certificate-track.js";
import { assertDayOrder, dayFilter, fromDay, toDay } from "../lib/day-range.js";
import { attachment } from "../lib/downloads.js";
import { certificateIssued, certificateRevoked } from "../lib/events.js";
import { conflict, gone, idParams, notFound, optionalText, pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { issueCertificate } from "../lib/issue-certificate.js";
import { transaction } from "../lib/notify.js";
import { assertNotOwn, assertPersonInScope } from "../lib/scope.js";
import { getSettings } from "../lib/settings.js";
import { sentence } from "../lib/text.js";
import { formatLongDate, formatShortDate } from "../lib/time.js";
import { isAccredited } from "../lib/training-status.js";
import { certificateCards, certificateRows, certificateSelect, type CertificateData } from "../lib/views.js";

const idField = z.string().min(1).max(60);

const listQuery = pageQuery.extend({
  search: z.string().trim().max(120).optional(),
  courseId: idField.optional(),
  serviceId: idField.optional(),
  clientId: idField.optional(),
  stage: z.enum(["ISSUED", "PRINTED", "SIGNED", "DELIVERED"]).optional(),
  status: z.enum(["ISSUED", "REVOKED"]).optional(),
  from: fromDay.optional(),
  to: toDay.optional()
});

const pdfQuery = z.object({ variant: z.enum(["digital", "print"]).default("digital"), download: z.string().max(5).optional() });

const revokeInput = z.object({ reason: z.string().trim().min(5).max(300) });

const trackInput = z.object({
  ids: z.array(idField).min(1).max(200),
  step: z.enum(["PRINTED", "SIGNED", "DELIVERED", "CLIENT_SHARED"]),
  /** Se guarda al entregar: quién la recibió o dónde se dejó. */
  note: optionalText(300),
  undo: z.boolean().default(false)
});

export async function registerCertificateRoutes(server: FastifyInstance) {
  // -------------------------------------------------------------------------
  // Comprobar y ver
  // -------------------------------------------------------------------------

  server.get("/certificates/verify/:code", async (request): Promise<CertificateCheck> => {
    const { code } = parse(z.object({ code: z.string().max(300) }), request.params);
    return checkCertificate(code, request.ip, new Date());
  });

  server.get("/certificates/:id", async (request): Promise<CertificateCard> => {
    const auth = await authenticate(request);
    const row = await visibleCertificate(auth, parse(idParams, request.params).id);
    const [card] = await certificateCards([row], new Date());
    return card!;
  });

  server.get("/certificates/:id/pdf", async (request, reply) => {
    const auth = await authenticate(request);
    const { variant, download } = parse(pdfQuery, request.query);
    const row = await visibleCertificate(auth, parse(idParams, request.params).id);
    if (row.status === "REVOKED") {
      throw await revokedError(row);
    }
    const item = await printableCertificate(row);
    const pdf = await renderCertificates([item], variant);
    const name = `Constancia ${item.snapshot.personName} ${item.snapshot.courseTitle}.pdf`;
    return sendPdf(reply, pdf, name, download === "1");
  });

  server.get("/certificates/:id/image", async (request, reply) => {
    const auth = await authenticate(request);
    const row = await visibleCertificate(auth, parse(idParams, request.params).id);
    if (row.status === "REVOKED") {
      throw await revokedError(row);
    }
    const pdf = await renderCertificates([await printableCertificate(row)], "digital");
    return reply.type("image/webp").send(await sheetImage(pdf));
  });

  // -------------------------------------------------------------------------
  // Lista y pendientes
  // -------------------------------------------------------------------------

  server.get("/certificates", async (request): Promise<CertificatesPage> => {
    const auth = await authorize(request, "PEOPLE_VIEW");
    const query = parse(listQuery, request.query);
    assertDayOrder(query);
    const { courseId, serviceId, clientId } = query;
    const issuedAt = dayFilter(query);
    const where = {
      AND: [
        certificateScope(auth),
        courseId ? { courseId } : {},
        serviceId ? { user: { serviceAssignments: { some: { endedAt: null, serviceId } } } } : {},
        clientId ? { user: { serviceAssignments: { some: { endedAt: null, service: { clientId } } } } } : {},
        issuedAt ? { issuedAt } : {}
      ]
    };
    const { rows, total, counts } = await findCertificates(where, query, pageArgs(query));
    return { ...pageResult(await certificateRows(rows, new Date()), total, query), counts };
  });

  server.get("/certificates/services", async (request): Promise<CertificateService[]> => {
    const auth = await authorize(request, "PEOPLE_VIEW");
    return getPrisma().service.findMany({
      where: isAdmin(auth)
        ? {}
        : { assignments: { some: { endedAt: null, user: { certificates: { some: certificateScope(auth) } } } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true, client: { select: { id: true, name: true } } }
    });
  });

  server.get("/certificates/pending", async (request): Promise<PendingCertificate[]> => {
    const auth = await authorize(request, "CERTIFICATES_ISSUE");
    return pendingCertificates(auth, new Date());
  });

  // -------------------------------------------------------------------------
  // Emitir y revocar
  // -------------------------------------------------------------------------

  server.post("/certificates", async (request, reply): Promise<CertificateRow> => {
    const auth = await authorize(request, "CERTIFICATES_ISSUE");
    const { userId, courseId } = parse(z.object({ userId: idField, courseId: idField }), request.body);
    assertNotOwn(auth, [userId], "Tu propia constancia la emite otra persona del equipo.");
    await assertPersonInScope(auth, userId);
    const now = new Date();
    const courseTitle = await assertCanIssue(userId, courseId, now);

    const { outcome, certificate } = await transaction(async (tx) => {
      const result = await issueCertificate(tx, { userId, courseId, issuedById: auth.userId, now });
      if (result.outcome === "ISSUED") {
        await certificateIssued(tx, { userId, courseId, courseTitle, certificate: result.certificate, now });
      }
      return result;
    });
    const row = await freshCertificate(certificate.id);
    if (outcome !== "ISSUED") {
      throw conflict(`${row.user.displayName} ya tiene su constancia de ${courseTitle}, con folio ${row.folio}.`, "ALREADY_ISSUED");
    }
    await log(request, auth, "CERTIFICATE_ISSUED_BY_ADMIN", `Emitió ${certificateLabel(row)}.`, [row]);
    reply.code(201);
    return toRow(row);
  });

  server.post("/certificates/:id/revoke", async (request): Promise<CertificateRow> => {
    const auth = await authorize(request, "CERTIFICATES_ISSUE");
    const { reason } = parse(revokeInput, request.body);
    const { id } = parse(idParams, request.params);
    const [row] = await managedCertificates(auth, [id]);
    const { userId, folio, course } = row!;
    const now = new Date();

    // Si dos personas la revocan a la vez, vale el motivo de la primera y sale un solo aviso.
    const revoked = await transaction(async (tx) => {
      const { count } = await tx.certificate.updateMany({
        where: { id, status: "ISSUED" },
        data: { status: "REVOKED", revokedAt: now, revokedById: auth.userId, revokeReason: reason }
      });
      if (count > 0) {
        await certificateRevoked(tx, { userId, courseTitle: course.title, reason, certificate: { id, folio }, now });
      }
      return count > 0;
    });
    if (revoked) {
      await log(request, auth, "CERTIFICATE_REVOKED", `Revocó ${certificateLabel(row!)}. Motivo: ${sentence(reason)}`, [row!]);
    }
    return toRow(await freshCertificate(id));
  });

  // -------------------------------------------------------------------------
  // El papel
  // -------------------------------------------------------------------------

  server.post("/certificates/track", async (request): Promise<{ updated: number }> => {
    const auth = await authorize(request, "CERTIFICATES_ISSUE");
    const { ids, step, undo, note = null } = parse(trackInput, request.body);
    const rows = await managedCertificates(auth, ids);
    assertNoneRevoked(rows);

    const changed = await transaction((tx) =>
      undo ? undoStep(tx, ids, step) : markStep(tx, ids, step, { userId: auth.userId, note, now: new Date() })
    );
    if (changed.length > 0) {
      const about = rows.filter((row) => changed.includes(row.id));
      await log(request, auth, "CERTIFICATE_TRACKED", trackSummary(about, step, undo, note), about);
    }
    return { updated: changed.length };
  });

  server.post("/certificates/print", async (request, reply) => {
    const auth = await authorize(request, "CERTIFICATES_ISSUE");
    const { ids } = parse(z.object({ ids: z.array(idField).min(1).max(100) }), request.body);
    const rows = await managedCertificates(auth, ids);
    assertNoneRevoked(rows);
    const pdf = await renderCertificates(await Promise.all(rows.map(printableCertificate)), "print");
    return sendPdf(reply, pdf, `Constancias ${formatShortDate(new Date())}.pdf`, true);
  });
}

const freshCertificate = (id: string): Promise<CertificateData> =>
  getPrisma().certificate.findUniqueOrThrow({ where: { id }, select: certificateSelect });

async function toRow(certificate: CertificateData): Promise<CertificateRow> {
  const [row] = await certificateRows([certificate], new Date());
  return row!;
}

/** Título del curso si se puede emitir, o el motivo por el que no. */
async function assertCanIssue(userId: string, courseId: string, now: Date): Promise<string> {
  const prisma = getPrisma();
  const [course, person, enrollment] = await Promise.all([
    prisma.course.findUnique({ where: { id: courseId }, select: { title: true, certificateEnabled: true } }),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { displayName: true } }),
    prisma.enrollment.findUnique({
      where: { userId_courseId: { userId, courseId } },
      select: { status: true, completedAt: true, accreditedAt: true, accreditedUntil: true }
    })
  ]);
  if (!course) {
    throw notFound("No encontramos ese curso.");
  }
  // Vale para todos: ni quien imparte el curso ni un administrador se emiten una sin acreditarlo.
  if (!enrollment || !(isAccredited(enrollment, now) || enrollment.completedAt)) {
    throw conflict(`${person.displayName} no tiene acreditado ${course.title}. La constancia sale cuando termine el curso.`, "NOT_ACCREDITED");
  }
  if (!course.certificateEnabled) {
    throw conflict(`${course.title} no entrega constancia. Enciéndela en los datos del curso y vuelve a intentarlo.`);
  }
  return course.title;
}

/** Le dice a su dueño, o a TSC, por qué ya no se descarga y con quién hablarlo. */
async function revokedError(row: CertificateData) {
  const { support } = await getSettings();
  const since = row.revokedAt ? ` el ${formatLongDate(row.revokedAt)}` : "";
  const reason = row.revokeReason ? ` Motivo: ${sentence(row.revokeReason)}` : "";
  return gone(`Esta constancia se revocó${since} y ya no se puede descargar.${reason} Si tienes dudas, habla con ${support.name}.`, "REVOKED");
}

function sendPdf(reply: FastifyReply, pdf: Buffer, name: string, download: boolean) {
  const disposition = attachment(name);
  return reply
    .type("application/pdf")
    .header("content-disposition", download ? disposition : disposition.replace("attachment", "inline"))
    .send(pdf);
}

/** Queda en la historia de cada persona, sea una constancia o un lote. */
function log(request: FastifyRequest, auth: AuthContext, action: AuditActionName, summary: string, rows: CertificateData[]) {
  const userIds = [...new Set(rows.map((row) => row.userId))];
  return logAdminAction({
    actorId: auth.userId,
    action,
    summary,
    ...(userIds.length === 1 ? { targetType: "USER", targetId: userIds[0]! } : {}),
    metadata: { userIds, certificateIds: rows.map((row) => row.id) },
    logger: request.log
  });
}
