/** Capacitación en sitio: programarla, pasar lista, cerrarla y su lista de asistencia. */
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Page, SessionDetail, SessionRow } from "../contract.js";
import { logAdminAction } from "../lib/audit.js";
import { authorize, authorizeStaff, type AuthContext } from "../lib/auth.js";
import { assertDayOrder, dayFilter, fromDay, toDay } from "../lib/day-range.js";
import { attachment } from "../lib/downloads.js";
import { blankToNull } from "../lib/fields.js";
import { conflict, HttpError, idParams, pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { normalizeText } from "../lib/search.js";
import { closeSession, takeAttendance } from "../lib/session-attendance.js";
import { cancelSession, createSession, updateSession } from "../lib/session-changes.js";
import { sessionSheet } from "../lib/session-sheet.js";
import { formatShortDate } from "../lib/time.js";
import { assertNotCancelled, changeSession, sessionDetail, sessionName, sessionScope, type SessionChange } from "../lib/training-sessions.js";
import { removeUnusedAssets, withUpload } from "../lib/uploads.js";
import { sessionRow, sessionSelect } from "../lib/views.js";

const id = z.string().min(1).max(60);

/** Más gente que esta no cabe en una lista que se pasa a mano. */
const MAX_PEOPLE = 300;

const listQuery = pageQuery.extend({
  from: fromDay.optional(),
  to: toDay.optional(),
  status: z.enum(["SCHEDULED", "DONE", "CANCELLED"]).optional(),
  courseId: id.optional(),
  serviceId: id.optional()
});

const webAddress = z.url({ protocol: /^https?$/ });

const sessionInput = z.object({
  title: z.string().trim().min(1).max(160),
  courseId: blankToNull(60).exactOptional(),
  serviceId: blankToNull(60).exactOptional(),
  instructorId: blankToNull(60).exactOptional(),
  place: blankToNull(200).exactOptional(),
  meetingUrl: blankToNull(500)
    .refine((value) => value === null || webAddress.safeParse(value).success, "Escribe una dirección web completa, con https://.")
    .exactOptional(),
  startsAt: z.iso
    .datetime({ offset: true, error: "Elige la fecha y la hora." })
    .transform((value) => new Date(value))
    .refine((date) => date.getUTCFullYear() >= 2000 && date.getUTCFullYear() <= 2100, "Revisa el año."),
  durationMin: z.number().int().min(5).max(1440).nullable().exactOptional(),
  capacity: z.number().int().min(1).max(MAX_PEOPLE).nullable().exactOptional(),
  topics: z
    .array(z.string().trim().min(1).max(120))
    .max(30)
    .transform((topics) => [...new Map(topics.map((topic) => [normalizeText(topic), topic])).values()])
    .exactOptional(),
  notes: blankToNull(2000).exactOptional(),
  userIds: z.array(id).max(MAX_PEOPLE)
});

const attendanceInput = z.object({
  items: z
    .array(z.object({ userId: id, attended: z.boolean().nullable(), practiceOk: z.boolean().nullable(), notes: blankToNull(500).exactOptional() }))
    .min(1)
    .max(MAX_PEOPLE)
});

/** Lo anota, si de verdad cambió algo, y regresa la sesión como quedó. */
async function finish(request: FastifyRequest, auth: AuthContext, sessionId: string, change: SessionChange): Promise<SessionDetail> {
  if (change) {
    await logAdminAction({
      actorId: auth.userId,
      action: "TRAINING_SESSION_CHANGED",
      summary: change.summary,
      targetType: "SESSION",
      targetId: sessionId,
      metadata: { userIds: change.userIds },
      logger: request.log
    });
  }
  return sessionDetail(auth, sessionId);
}

export async function registerSessionRoutes(server: FastifyInstance) {
  server.get("/sessions", async (request): Promise<Page<SessionRow>> => {
    const auth = await authorizeStaff(request);
    const query = parse(listQuery, request.query);
    assertDayOrder(query);
    const startsAt = dayFilter(query);
    const where = {
      AND: [
        sessionScope(auth),
        startsAt ? { startsAt } : {},
        query.status ? { status: query.status } : {},
        query.courseId ? { courseId: query.courseId } : {},
        query.serviceId ? { serviceId: query.serviceId } : {}
      ]
    };
    // En una agenda va primero la más próxima. En el historial, la más reciente.
    const direction = query.status === "SCHEDULED" || query.from ? "asc" : "desc";
    const prisma = getPrisma();
    const [rows, total] = await Promise.all([
      prisma.trainingSession.findMany({
        where,
        orderBy: [{ startsAt: direction }, { id: "asc" }],
        ...pageArgs(query),
        select: sessionSelect
      }),
      prisma.trainingSession.count({ where })
    ]);
    return pageResult(rows.map(sessionRow), total, query);
  });

  server.post("/sessions", async (request, reply): Promise<SessionDetail> => {
    const auth = await authorize(request, "TRAINING_RELEASE");
    const input = parse(sessionInput, request.body);
    const session = await createSession(auth, input, new Date());
    reply.code(201);
    return finish(request, auth, session.id, session.change);
  });

  server.get("/sessions/:id", async (request): Promise<SessionDetail> => {
    const auth = await authorizeStaff(request);
    return sessionDetail(auth, parse(idParams, request.params).id);
  });

  server.put("/sessions/:id", async (request): Promise<SessionDetail> => {
    const auth = await authorize(request, "TRAINING_RELEASE");
    const session = parse(idParams, request.params);
    const input = parse(sessionInput, request.body);
    return finish(request, auth, session.id, await updateSession(auth, session.id, input, new Date()));
  });

  server.put("/sessions/:id/attendance", async (request): Promise<SessionDetail> => {
    const auth = await authorize(request, "TRAINING_RELEASE");
    const session = parse(idParams, request.params);
    const { items } = parse(attendanceInput, request.body);
    return finish(request, auth, session.id, await takeAttendance(auth, session.id, items, new Date()));
  });

  server.post("/sessions/:id/close", async (request): Promise<SessionDetail> => {
    const auth = await authorize(request, "TRAINING_RELEASE");
    const session = parse(idParams, request.params);
    return finish(request, auth, session.id, await closeSession(auth, session.id, new Date()));
  });

  server.post("/sessions/:id/cancel", async (request): Promise<SessionDetail> => {
    const auth = await authorize(request, "TRAINING_RELEASE");
    const session = parse(idParams, request.params);
    return finish(request, auth, session.id, await cancelSession(auth, session.id, new Date()));
  });

  /**
   * La foto de la lista firmada o de la clase. Una nueva reemplaza a la anterior, si es la que
   * tenía a la vista quien la tomó. La de otra persona no se quita sin preguntar.
   */
  server.post("/sessions/:id/evidence", async (request): Promise<SessionDetail> => {
    const auth = await authorize(request, "TRAINING_RELEASE");
    const session = parse(idParams, request.params);
    return withUpload(request, { kinds: ["IMAGE", "DOCUMENT"], maxMb: 15 }, async ({ file, fields: { over } }) => {
      if (file.kind === "DOCUMENT" && file.mimeType !== "application/pdf") {
        throw new HttpError(415, "Sube una foto o un PDF.", { code: "FILE_TYPE" });
      }
      const { previous, change } = await changeSession(auth, session.id, async (tx, current) => {
        assertNotCancelled(current);
        const shown = current.evidenceAssetId
          ? await tx.asset.findUnique({ where: { id: current.evidenceAssetId }, select: { checksum: true, uploadedById: true } })
          : null;
        // Ya había llegado y se perdió la respuesta: el teléfono la manda otra vez.
        if (shown?.uploadedById === auth.userId && shown.checksum === file.checksum) {
          return { previous: null, change: null };
        }
        if (shown && over !== undefined && over !== current.evidenceAssetId) {
          throw conflict("Mientras tu foto llegaba, alguien subió otra evidencia. ¿Mandas la tuya en su lugar?", "EVIDENCE_CHANGED");
        }
        const asset = await file.save({ private: true, uploadedById: auth.userId, title: `Evidencia de ${current.title}` }, tx);
        await tx.trainingSession.update({ where: { id: current.id }, data: { evidenceAssetId: asset.id } });
        const verb = current.evidenceAssetId ? "Cambió" : "Subió";
        return { previous: current.evidenceAssetId, change: { summary: `${verb} la evidencia de ${sessionName(current)}.`, userIds: [] } };
      });
      await removeUnusedAssets([previous]);
      return finish(request, auth, session.id, change);
    });
  });

  server.get("/sessions/:id/sheet.pdf", async (request, reply) => {
    const auth = await authorizeStaff(request);
    const session = await sessionDetail(auth, parse(idParams, request.params).id);
    const name = `Lista de asistencia ${session.title} ${formatShortDate(new Date(session.startsAt))}.pdf`;
    const file = await sessionSheet(session);
    return reply.header("content-disposition", attachment(name)).type("application/pdf").send(file);
  });
}
