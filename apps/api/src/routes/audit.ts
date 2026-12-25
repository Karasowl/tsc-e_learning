/** Bitácora: quién hizo qué, a quién y cuándo, con buscador, filtros y páginas. */
import { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AuditOptions, AuditRow, Page } from "../contract.js";
import { auditOptions, auditRow, auditSelect } from "../lib/audit.js";
import { authorize } from "../lib/auth.js";
import { assertDayOrder, fromDay, toDay } from "../lib/day-range.js";
import { pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { normalizeText } from "../lib/search.js";

const filters = pageQuery.extend({
  search: z.string().trim().max(120).optional(),
  actorId: z.string().max(60).optional(),
  action: z.string().max(60).optional(),
  targetId: z.string().max(60).optional(),
  from: fromDay.optional(),
  to: toDay.optional()
});

/**
 * Va directo en SQL porque la búsqueda no distingue acentos, y porque junta en un solo
 * texto lo que pasó y quién lo hizo: "ana bitácora" encuentra lo que Ana hizo con ese curso.
 */
function eventsFrom(query: z.output<typeof filters>): Prisma.Sql {
  const { actorId, action, targetId, from, to } = query;
  const patterns = normalizeText(query.search ?? "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 6)
    .map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`);
  const conditions = [
    ...(actorId ? [Prisma.sql`event."actorId" = ${actorId}`] : []),
    ...(action ? [Prisma.sql`event.action = ${action}`] : []),
    // Lo mismo que auditAboutPerson: también los cambios de muchas personas a la vez.
    ...(targetId
      ? [Prisma.sql`(event."targetId" = ${targetId} OR event.metadata -> 'userIds' @> to_jsonb(${targetId}::text))`]
      : []),
    ...(from ? [Prisma.sql`event."createdAt" >= ${from}`] : []),
    ...(to ? [Prisma.sql`event."createdAt" <= ${to}`] : []),
    ...(patterns.length > 0
      ? [
          Prisma.sql`translate(
            lower(concat_ws(' ', event.summary, actor."displayName")),
            'áéíóúüñàèìòù', 'aeiouunaeiou'
          ) LIKE ALL (${patterns})`
        ]
      : [])
  ];
  return Prisma.sql`
    FROM "AuditEvent" event
    LEFT JOIN "User" actor ON actor.id = event."actorId"
    ${conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}` : Prisma.empty}`;
}

export async function registerAuditRoutes(server: FastifyInstance) {
  server.get("/audit", async (request): Promise<Page<AuditRow>> => {
    await authorize(request, "AUDIT_VIEW");
    const query = parse(filters, request.query);
    assertDayOrder(query);
    const prisma = getPrisma();
    const events = eventsFrom(query);
    const { skip, take } = pageArgs(query);
    const [found, counted] = await Promise.all([
      prisma.$queryRaw<Array<{ id: string }>>`
        SELECT event.id ${events} ORDER BY event."createdAt" DESC, event.id DESC LIMIT ${take} OFFSET ${skip}`,
      prisma.$queryRaw<Array<{ total: number }>>`SELECT count(*)::int AS total ${events}`
    ]);
    const rows = await prisma.auditEvent.findMany({
      where: { id: { in: found.map((row) => row.id) } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: auditSelect
    });
    return pageResult(rows.map(auditRow), counted[0]?.total ?? 0, query);
  });

  server.get("/audit/options", async (request): Promise<AuditOptions> => {
    await authorize(request, "AUDIT_VIEW");
    return auditOptions();
  });
}
