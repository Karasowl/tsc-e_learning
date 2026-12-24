/** Anuncios: quién los publica, a quién le llegan y cuántos los leyeron. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AnnouncementItem, AnnouncementReach, AnnouncementRow, Ok, Page } from "../contract.js";
import { announcementAudience, announcementItem, announcementSelect, announcementsFor, RECENT, type AnnouncementData } from "../lib/announcements.js";
import { logAdminAction, type AuditActionName } from "../lib/audit.js";
import { authenticate, authorize, isAdmin, type AuthContext } from "../lib/auth.js";
import { queueStaffEmail } from "../lib/events.js";
import { badRequest, conflict, forbidden, idParams, notFound, pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { announcementHref, notify, transaction, type Db } from "../lib/notify.js";
import { escapeHtml, excerpt } from "../lib/rich-text.js";
import { assertServiceInScope, courseScope, serviceScope } from "../lib/scope.js";
import { listText, plural } from "../lib/text.js";

/** Lo mismo, del mismo autor y en este rato, es un doble toque o un reintento sin señal. */
const REPEAT_MS = 10 * 60_000;
const NOT_YOURS = "Este anuncio solo lo puede cambiar quien lo escribió o la administración.";

const announcementInput = z.object({
  title: z.string().trim().min(1).max(200).transform((text) => text.replace(/\s+/g, " ")),
  body: z.string().trim().min(1).max(5000).transform((text) => text.replace(/\r\n?/g, "\n")),
  scope: z.enum(["GLOBAL", "COURSE", "SERVICE"]),
  courseId: z.string().max(60).nullish(),
  serviceId: z.string().max(60).nullish(),
  publish: z.boolean()
});
const reachQuery = announcementInput.pick({ scope: true, courseId: true, serviceId: true });
const listQuery = pageQuery.extend({ courseId: z.string().max(60).optional() });
type Input = z.output<typeof announcementInput>;
type Target = Pick<AnnouncementData, "scope" | "courseId" | "serviceId">;

// ---------------------------------------------------------------------------
// Alcance
// ---------------------------------------------------------------------------

/** Administración ve todos. El instructor, los suyos y los publicados para sus cursos y servicios. */
function announcementScope(auth: AuthContext): Prisma.AnnouncementWhereInput {
  if (isAdmin(auth)) {
    return {};
  }
  return {
    OR: [
      { authorId: auth.userId },
      { publishedAt: { not: null }, scope: "COURSE", course: courseScope(auth) },
      { publishedAt: { not: null }, scope: "SERVICE", service: serviceScope(auth) }
    ]
  };
}

const canEdit = (auth: AuthContext, row: AnnouncementData) =>
  isAdmin(auth) || (row.authorId === auth.userId && row.scope !== "GLOBAL");

const findVisible = (auth: AuthContext, id: string) =>
  getPrisma().announcement.findFirst({ where: { AND: [{ id }, announcementScope(auth)] }, select: announcementSelect });

/** A quién va, si le toca a quien lo escribe. */
async function resolveTarget(auth: AuthContext, input: z.output<typeof reachQuery>): Promise<Target> {
  if (input.scope === "GLOBAL") {
    if (!isAdmin(auth)) {
      throw forbidden("Solo la administración publica anuncios para todos. Elige un curso o un servicio.");
    }
    return { scope: "GLOBAL", courseId: null, serviceId: null };
  }
  if (input.scope === "COURSE") {
    if (!input.courseId) {
      throw badRequest("Elige el curso al que va el anuncio.", { courseId: "Elige un curso." });
    }
    const course = await getPrisma().course.findFirst({
      where: { AND: [{ id: input.courseId }, courseScope(auth)] },
      select: { id: true }
    });
    if (!course) {
      throw notFound("No encontramos ese curso.");
    }
    return { scope: "COURSE", courseId: course.id, serviceId: null };
  }
  if (!input.serviceId) {
    throw badRequest("Elige el servicio al que va el anuncio.", { serviceId: "Elige un servicio." });
  }
  await assertServiceInScope(auth, input.serviceId);
  return { scope: "SERVICE", courseId: null, serviceId: input.serviceId };
}

/** Sin mandar el curso o el servicio se entiende que es el mismo. */
function sameTarget(row: AnnouncementData, input: Input): boolean {
  return (
    row.scope === input.scope &&
    (row.scope !== "COURSE" || (input.courseId ?? row.courseId) === row.courseId) &&
    (row.scope !== "SERVICE" || (input.serviceId ?? row.serviceId) === row.serviceId)
  );
}

// ---------------------------------------------------------------------------
// Bandejas
// ---------------------------------------------------------------------------

const inboxOf = (id: string) => ({ linkType: "announcement", linkId: id });

/** El aviso lleva el principio. El anuncio completo se lee en su pantalla. */
const noticeBody = (body: string) => excerpt(escapeHtml(body), 200);

/** "todos", "el curso Rondines" o "el servicio Planta Norte". */
function audienceText(row: AnnouncementData): string {
  const { scopeLabel } = announcementItem(row);
  return row.scope === "GLOBAL" ? "todos" : `${row.scope === "COURSE" ? "el curso" : "el servicio"} ${scopeLabel}`;
}

/** Avisa a quienes les toca y deja la copia por correo que TSC haya configurado. */
async function announce(tx: Db, row: AnnouncementData, now: Date): Promise<void> {
  const reached = await notify(tx, {
    userIds: await announcementAudience(tx, row),
    kind: "ANNOUNCEMENT",
    title: row.title,
    body: noticeBody(row.body),
    href: announcementHref(row.id),
    link: { type: "announcement", id: row.id },
    push: true,
    now
  });
  await queueStaffEmail(tx, {
    eventType: "ANNOUNCEMENT_PUBLISHED",
    userId: null,
    courseId: row.courseId,
    payload: {
      announcementTitle: row.title,
      body: row.body,
      authorName: row.author?.displayName ?? null,
      target: audienceText(row),
      peopleCount: reached
    }
  });
}

/** Los renglones, con a cuántas personas les llegó cada uno y cuántas ya lo leyeron. */
async function announcementRows(auth: AuthContext, rows: AnnouncementData[]): Promise<AnnouncementRow[]> {
  const inboxes = await getPrisma().notification.groupBy({
    by: ["linkId"],
    where: { linkType: "announcement", linkId: { in: rows.map((row) => row.id) } },
    _count: { _all: true, readAt: true }
  });
  const countOf = new Map(inboxes.map((inbox) => [inbox.linkId, inbox._count]));
  return rows.map((row) => ({
    ...announcementItem(row),
    scope: row.scope,
    courseId: row.courseId,
    serviceId: row.serviceId,
    published: row.publishedAt !== null,
    reached: countOf.get(row.id)?._all ?? 0,
    read: countOf.get(row.id)?.readAt ?? 0,
    canEdit: canEdit(auth, row)
  }));
}

// ---------------------------------------------------------------------------
// Bitácora
// ---------------------------------------------------------------------------

/** Qué cambió, con el valor de antes y el nuevo. Null si quedó igual. */
function changesText(before: AnnouncementData, after: AnnouncementData): string | null {
  const changes = [
    ...(before.title === after.title ? [] : [`el título, ahora "${after.title}"`]),
    ...(before.body === after.body ? [] : ["el texto"]),
    ...(audienceText(before) === audienceText(after) ? [] : [`a quién va, de ${audienceText(before)} a ${audienceText(after)}`])
  ];
  return changes.length > 0
    ? `Cambió ${before.publishedAt ? "el anuncio" : "el borrador"} "${before.title}": ${listText(changes)}.`
    : null;
}

const publishedText = (row: AnnouncementData, reached: number) =>
  `Publicó un anuncio para ${audienceText(row)}, que le llegó a ${plural(reached, "persona", "personas")}: "${row.title}".`;

const note = (request: FastifyRequest, auth: AuthContext, row: AnnouncementData, action: AuditActionName, summary: string, before = row) =>
  logAdminAction({
    actorId: auth.userId,
    action,
    summary,
    targetType: "ANNOUNCEMENT",
    targetId: row.id,
    metadata: { before: { title: before.title, body: before.body }, after: { title: row.title, body: row.body } },
    logger: request.log
  });

// ---------------------------------------------------------------------------
// Rutas
// ---------------------------------------------------------------------------

export async function registerAnnouncementRoutes(server: FastifyInstance) {
  server.get("/me/announcements", async (request): Promise<AnnouncementItem[]> => {
    const { userId } = await authenticate(request);
    // Lo que ya le llegó lo sigue leyendo completo, aunque haya cambiado de servicio.
    const received = await getPrisma().notification.findMany({
      where: { userId, linkType: "announcement" },
      orderBy: { createdAt: "desc" },
      take: RECENT,
      select: { linkId: true }
    });
    return announcementsFor(userId, RECENT, received.flatMap(({ linkId }) => linkId ?? []));
  });

  server.get("/announcements", async (request): Promise<Page<AnnouncementRow>> => {
    const auth = await authorize(request, "ANNOUNCEMENTS_PUBLISH");
    const { courseId, ...query } = parse(listQuery, request.query);
    const where = { AND: [announcementScope(auth), courseId ? { courseId } : {}] };
    const [rows, total] = await Promise.all([
      getPrisma().announcement.findMany({
        where,
        // Los borradores van arriba: todavía les falta algo.
        orderBy: [{ publishedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }, { id: "desc" }],
        ...pageArgs(query),
        select: announcementSelect
      }),
      getPrisma().announcement.count({ where })
    ]);
    return pageResult(await announcementRows(auth, rows), total, query);
  });

  server.get("/announcements/reach", async (request): Promise<AnnouncementReach> => {
    const auth = await authorize(request, "ANNOUNCEMENTS_PUBLISH");
    const target = await resolveTarget(auth, parse(reachQuery, request.query));
    return { people: (await announcementAudience(getPrisma(), target)).length };
  });

  server.post("/announcements", async (request, reply): Promise<AnnouncementRow> => {
    const auth = await authorize(request, "ANNOUNCEMENTS_PUBLISH");
    const input = parse(announcementInput, request.body);
    const content = { title: input.title, body: input.body, ...(await resolveTarget(auth, input)), authorId: auth.userId };
    const now = new Date();

    const { row, isNew } = await transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`anuncio:${auth.userId}`}, 0))`;
      const same = await tx.announcement.findFirst({
        where: {
          ...content,
          publishedAt: input.publish ? { not: null } : null,
          createdAt: { gte: new Date(now.getTime() - REPEAT_MS) }
        },
        select: announcementSelect
      });
      if (same) {
        return { row: same, isNew: false };
      }
      const created = await tx.announcement.create({
        data: { ...content, createdAt: now, publishedAt: input.publish ? now : null },
        select: announcementSelect
      });
      if (input.publish) {
        await announce(tx, created, now);
      }
      return { row: created, isNew: true };
    });

    const [result] = await announcementRows(auth, [row]);
    if (isNew && input.publish) {
      await note(request, auth, row, "ANNOUNCEMENT_PUBLISHED", publishedText(row, result!.reached));
    } else if (isNew) {
      await note(request, auth, row, "ANNOUNCEMENT_CHANGED", `Guardó el borrador de un anuncio para ${audienceText(row)}: "${row.title}".`);
    }
    reply.code(201);
    return result!;
  });

  server.put("/announcements/:id", async (request): Promise<AnnouncementRow> => {
    const auth = await authorize(request, "ANNOUNCEMENTS_PUBLISH");
    const { id } = parse(idParams, request.params);
    const input = parse(announcementInput, request.body);
    const found = await findVisible(auth, id);
    if (!found) {
      throw notFound("No encontramos ese anuncio.");
    }
    if (!canEdit(auth, found)) {
      throw forbidden(NOT_YOURS);
    }
    const text = { title: input.title, body: input.body };
    const target = found.publishedAt ? null : await resolveTarget(auth, input);
    const now = new Date();

    const { before, after, justPublished } = await transaction(async (tx) => {
      // Solo uno encuentra el borrador: dos personas que publican a la vez no avisan dos veces.
      const draft = target
        ? await tx.announcement.updateMany({
            where: { id, publishedAt: null },
            data: { ...text, ...target, publishedAt: input.publish ? now : null }
          })
        : { count: 0 };
      const current = await tx.announcement.findUnique({ where: { id }, select: announcementSelect });
      if (!current) {
        throw notFound("Ese anuncio ya no existe.");
      }
      if (draft.count > 0) {
        if (input.publish) {
          await announce(tx, current, now);
        }
        return { before: found, after: current, justPublished: input.publish };
      }

      // Ya estaba publicado: se corrige el texto, también en las bandejas, y no vuelve a sonar.
      if (!input.publish) {
        throw conflict("Este anuncio ya se publicó y no puede volver a ser borrador. Si ya no va, bórralo.", "ALREADY_PUBLISHED");
      }
      if (!sameTarget(current, input)) {
        throw conflict("Este anuncio ya le llegó a otras personas. Para avisarle a alguien más, publica otro.", "ALREADY_PUBLISHED");
      }
      const updated = await tx.announcement.update({ where: { id }, data: text, select: announcementSelect });
      await tx.notification.updateMany({ where: inboxOf(id), data: { title: text.title, body: noticeBody(text.body) } });
      return { before: current, after: updated, justPublished: false };
    });

    const [result] = await announcementRows(auth, [after]);
    const changes = changesText(before, after);
    if (justPublished) {
      await note(request, auth, after, "ANNOUNCEMENT_PUBLISHED", publishedText(after, result!.reached), before);
    } else if (changes) {
      await note(request, auth, after, "ANNOUNCEMENT_CHANGED", changes, before);
    }
    return result!;
  });

  server.delete("/announcements/:id", async (request): Promise<Ok> => {
    const auth = await authorize(request, "ANNOUNCEMENTS_PUBLISH");
    const { id } = parse(idParams, request.params);
    const row = await findVisible(auth, id);
    if (!row) {
      if ((await getPrisma().announcement.count({ where: { id } })) > 0) {
        throw notFound("No encontramos ese anuncio.");
      }
      // Alguien más lo borró, o fue un doble toque: ya no está, que es lo que se pidió.
      return { ok: true };
    }
    if (!canEdit(auth, row)) {
      throw forbidden(NOT_YOURS);
    }
    const { removed, reached } = await transaction(async (tx) => {
      const announcement = await tx.announcement.deleteMany({ where: { id } });
      const inbox = await tx.notification.deleteMany({ where: inboxOf(id) });
      return { removed: announcement.count, reached: inbox.count };
    });
    if (removed > 0) {
      const summary = row.publishedAt
        ? `Borró el anuncio "${row.title}", que le había llegado a ${plural(reached, "persona", "personas")}.`
        : `Borró el borrador "${row.title}".`;
      await note(request, auth, row, "ANNOUNCEMENT_CHANGED", summary);
    }
    return { ok: true };
  });
}
