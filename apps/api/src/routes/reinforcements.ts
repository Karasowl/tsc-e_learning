/** Exámenes cerrados al reprobar: a quién reforzar, quién lo atiende y cómo se vuelven a abrir. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Ok, Page, ReinforcementDetail, ReinforcementRow } from "../contract.js";
import { logAdminAction } from "../lib/audit.js";
import { authorize, isAdmin, type AuthContext } from "../lib/auth.js";
import { closeExpiredAttempts } from "../lib/exam-closing.js";
import { forbidden, idParams, notFound, optionalText, pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { transaction } from "../lib/notify.js";
import { changeReinforcement, openOneMore, resolvedError } from "../lib/reinforcement-changes.js";
import { reinforcementDetail } from "../lib/reinforcement-detail.js";
import { REINFORCEMENT_METHODS, releaseReinforcement } from "../lib/reinforcement.js";
import { excerpt } from "../lib/rich-text.js";
import { enrollmentScope, reinforcementScope } from "../lib/scope.js";
import { peopleMatching } from "../lib/search.js";
import { sentence } from "../lib/text.js";
import { reinforcementRows, reinforcementSelect } from "../lib/views.js";

const id = z.string().min(1).max(60);

const listQuery = pageQuery.extend({
  status: z.enum(["PENDING", "RELEASED", "CANCELLED"]).default("PENDING"),
  search: z.string().trim().max(120).optional(),
  courseId: id.optional(),
  serviceId: id.optional(),
  mine: z.string().max(5).optional()
});

const changeInput = z.object({
  assigneeId: id.nullable().optional(),
  // Un momento exacto y no un día: a las 6 p.m. de México ya es el día siguiente en hora universal.
  scheduledFor: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .nullable()
    .optional()
});

const releaseInput = z.object({
  method: z.enum(["EN_SITIO", "LLAMADA", "VIDEOLLAMADA", "PLATAFORMA"]),
  notes: optionalText(1000)
});

const quizParams = z.object({ quizId: id });
const oneMoreInput = z.object({ userId: id, notes: optionalText(1000) });

async function findCase(auth: AuthContext, caseId: string) {
  const item = await getPrisma().reinforcement.findFirst({
    where: { AND: [{ id: caseId }, reinforcementScope(auth)] },
    select: { userId: true, user: { select: { displayName: true } }, course: { select: { title: true } }, quiz: { select: { title: true } } }
  });
  if (!item) {
    throw notFound("No encontramos ese refuerzo.");
  }
  return item;
}

/** Un instructor también toma cursos, y no puede abrirse él solo el examen que reprobó. */
function assertNotOwn(auth: AuthContext, userId: string): void {
  if (userId === auth.userId && !isAdmin(auth)) {
    throw forbidden("Este examen es tuyo. Pídele a otra persona del equipo que te lo abra.");
  }
}

/** Las notas completas se quedan en el refuerzo. */
const withNotes = (summary: string, notes: string | null) => (notes ? sentence(`${summary} Notas: ${excerpt(notes)}`) : summary);

export async function registerReinforcementRoutes(server: FastifyInstance) {
  server.get("/reinforcements", async (request): Promise<Page<ReinforcementRow>> => {
    const auth = await authorize(request, "TRAINING_RELEASE");
    const query = parse(listQuery, request.query);
    const { status, courseId, serviceId } = query;
    const prisma = getPrisma();
    const pending = status === "PENDING";
    const where: Prisma.ReinforcementWhereInput = {
      AND: [
        reinforcementScope(auth),
        { status, ...(courseId ? { courseId } : {}), ...(query.mine === "1" ? { assigneeId: auth.userId } : {}) },
        { user: await peopleMatching(query.search) },
        // A quien ya no trabaja aquí no hay que reforzarlo.
        ...(pending ? [{ user: { status: { not: "DISABLED" as const } } }] : []),
        ...(serviceId ? [{ user: { serviceAssignments: { some: { serviceId, endedAt: null } } } }] : [])
      ]
    };
    const [rows, total] = await Promise.all([
      prisma.reinforcement.findMany({
        where,
        // Primero quien lleva más tiempo esperando. Ya resueltos, lo último primero.
        orderBy: [pending ? { createdAt: "asc" } : { resolvedAt: "desc" }, { id: "asc" }],
        ...pageArgs(query),
        select: reinforcementSelect
      }),
      prisma.reinforcement.count({ where })
    ]);
    return pageResult(await reinforcementRows(rows, new Date()), total, query);
  });

  server.get("/reinforcements/:id", async (request): Promise<ReinforcementDetail> => {
    const auth = await authorize(request, "TRAINING_RELEASE");
    const params = parse(idParams, request.params);
    await findCase(auth, params.id);
    return reinforcementDetail(auth, params.id, new Date());
  });

  server.put("/reinforcements/:id", async (request): Promise<ReinforcementDetail> => {
    const auth = await authorize(request, "TRAINING_RELEASE");
    const params = parse(idParams, request.params);
    const change = parse(changeInput, request.body);
    await findCase(auth, params.id);
    const now = new Date();
    const result = await changeReinforcement({ id: params.id, actorId: auth.userId, change, now });
    if (result) {
      await logAdminAction({
        actorId: auth.userId,
        action: "REINFORCEMENT_CHANGED",
        summary: result.summary,
        targetType: "USER",
        targetId: result.userId,
        metadata: { reinforcementId: params.id },
        logger: request.log
      });
    }
    return reinforcementDetail(auth, params.id, now);
  });

  server.post("/reinforcements/:id/release", async (request): Promise<ReinforcementDetail> => {
    const auth = await authorize(request, "TRAINING_RELEASE");
    const params = parse(idParams, request.params);
    const { method, notes = null } = parse(releaseInput, request.body);
    const item = await findCase(auth, params.id);
    assertNotOwn(auth, item.userId);
    const now = new Date();
    const released = await transaction((tx) =>
      releaseReinforcement(tx, { id: params.id, method, notes, resolvedById: auth.userId, now })
    );
    if (released) {
      const { user, course, quiz } = item;
      const how = `Se reforzó ${REINFORCEMENT_METHODS[method].toLowerCase()}.`;
      await logAdminAction({
        actorId: auth.userId,
        action: "EXAM_RELEASED",
        summary: withNotes(`Le abrió otro intento de "${quiz.title}" a ${user.displayName}, en "${course.title}". ${how}`, notes),
        targetType: "USER",
        targetId: item.userId,
        metadata: { reinforcementId: params.id },
        logger: request.log
      });
    } else {
      const { resolvedById, ...current } = await getPrisma().reinforcement.findUniqueOrThrow({
        where: { id: params.id },
        select: { status: true, resolvedById: true, resolvedBy: { select: { displayName: true } } }
      });
      // Si fue la misma persona, es su propio toque repetido y ya quedó como quería.
      if (current.status === "CANCELLED" || resolvedById !== auth.userId) {
        throw resolvedError(current);
      }
    }
    return reinforcementDetail(auth, params.id, now);
  });

  server.post("/quizzes/:quizId/release", async (request): Promise<Ok> => {
    const auth = await authorize(request, "TRAINING_RELEASE");
    const { quizId } = parse(quizParams, request.params);
    const { userId, notes = null } = parse(oneMoreInput, request.body);
    const enrollment = await getPrisma().enrollment.findFirst({
      where: { AND: [{ userId, course: { quizzes: { some: { id: quizId } } } }, enrollmentScope(auth)] },
      select: {
        user: { select: { displayName: true } },
        course: { select: { title: true, quizzes: { where: { id: quizId }, select: { title: true } } } }
      }
    });
    if (!enrollment) {
      throw notFound("Esa persona no tiene asignado este examen.");
    }
    assertNotOwn(auth, userId);
    const now = new Date();
    await closeExpiredAttempts(now, userId);
    await openOneMore({ userId, quizId, notes, actorId: auth.userId, now });
    const { user, course } = enrollment;
    await logAdminAction({
      actorId: auth.userId,
      action: "EXAM_RELEASED",
      summary: withNotes(`Le abrió otro intento de "${course.quizzes[0]!.title}" a ${user.displayName}, en "${course.title}".`, notes),
      targetType: "USER",
      targetId: userId,
      metadata: { quizId },
      logger: request.log
    });
    return { ok: true };
  });
}
