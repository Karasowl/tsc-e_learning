/** Clientes: sus datos de contacto, sus servicios y los reportes que se les han hecho. */
import { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { ClientDetail, ClientRow, Ok } from "../contract.js";
import { logAdminAction } from "../lib/audit.js";
import { authorize, isAdmin, type AuthContext } from "../lib/auth.js";
import { syncInBatches, takeTurn } from "../lib/batches.js";
import { blankToNull, duplicate, fieldChanges } from "../lib/fields.js";
import { conflict, idParams, notFound, parse } from "../lib/http.js";
import { transaction, type Db } from "../lib/notify.js";
import { clientReportRow, clientReportSelect, clientRows, serviceRows } from "../lib/rows.js";
import { serviceScope } from "../lib/scope.js";
import { matchesSearch, normalizeText } from "../lib/search.js";
import { peopleIn } from "../lib/service-people.js";
import { listText, plural } from "../lib/text.js";

const status = z.enum(["ACTIVE", "ARCHIVED"]);

const clientInput = z.object({
  name: z.string().trim().min(1).max(120),
  contactName: blankToNull(120).exactOptional(),
  contactEmail: blankToNull(160)
    .refine((value) => value === null || z.email().safeParse(value).success, "Escribe un correo válido, por ejemplo nombre@empresa.com.")
    .exactOptional(),
  contactPhone: blankToNull(40).exactOptional(),
  notes: blankToNull(2000).exactOptional()
});

const FIELDS = [
  ["name", "Nombre"],
  ["contactName", "Contacto"],
  ["contactEmail", "Correo"],
  ["contactPhone", "Teléfono"],
  ["notes", "Notas"]
] as const;

/** Los más recientes. Todos están en la pantalla de reportes, filtrada por cliente. */
const REPORTS_SHOWN = 30;

const NOT_FOUND = "No encontramos a ese cliente.";

/** Administración ve todos. Quien prepara reportes sin ser administrador, los que tienen un servicio suyo. */
const clientScope = (auth: AuthContext): Prisma.ClientWhereInput =>
  isAdmin(auth) ? {} : { services: { some: serviceScope(auth) } };

async function clientDetail(auth: AuthContext, id: string, now: Date): Promise<ClientDetail> {
  // Los mismos que un instructor puede abrir: los de sus servicios y los que hizo del cliente completo.
  const openable = isAdmin(auth) ? {} : { OR: [{ service: serviceScope(auth) }, { serviceId: null, createdById: auth.userId }] };
  const [rows, serviceList, reports] = await Promise.all([
    clientRows({ AND: [{ id }, clientScope(auth)] }, now, serviceScope(auth)),
    serviceRows({ AND: [{ clientId: id }, serviceScope(auth)] }, now),
    getPrisma().clientReport.findMany({
      where: { AND: [{ clientId: id }, openable] },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: REPORTS_SHOWN,
      select: clientReportSelect
    })
  ]);
  if (!rows[0]) {
    throw notFound(NOT_FOUND);
  }
  return { ...rows[0], serviceList, reports: reports.map(clientReportRow) };
}

/**
 * Dos clientes con el mismo nombre se confunden. Se llama con el turno tomado, para que dos
 * altas a la vez no se cuelen.
 */
async function assertNameFree(tx: Db, name: string, exceptId?: string): Promise<void> {
  const clients = await tx.client.findMany({ select: { id: true, name: true, status: true } });
  const same = clients.find((client) => client.id !== exceptId && normalizeText(client.name) === normalizeText(name));
  if (same) {
    throw duplicate(
      "name",
      same.status === "ARCHIVED"
        ? "Ya hay un cliente con ese nombre, archivado. Actívalo en lugar de crear otro."
        : "Ya hay un cliente con ese nombre."
    );
  }
}

function log(
  request: FastifyRequest,
  actor: AuthContext,
  clientId: string,
  summary: string,
  metadata?: Prisma.InputJsonObject
): Promise<void> {
  return logAdminAction({
    actorId: actor.userId,
    action: "CLIENT_CHANGED",
    summary,
    targetType: "CLIENT",
    targetId: clientId,
    ...(metadata ? { metadata } : {}),
    logger: request.log
  });
}

/**
 * Los servicios que se archivaron junto con el cliente, según quedó en la bitácora. Los que ya
 * estaban archivados desde antes no regresan con él.
 */
async function archivedTogether(clientId: string): Promise<string[]> {
  const event = await getPrisma().auditEvent.findFirst({
    where: { action: "CLIENT_CHANGED", targetId: clientId, metadata: { not: Prisma.AnyNull } },
    orderBy: { createdAt: "desc" },
    select: { metadata: true }
  });
  const found = z.object({ archivedServices: z.array(z.string()) }).safeParse(event?.metadata);
  return found.success ? found.data.archivedServices : [];
}

export async function registerClientRoutes(server: FastifyInstance) {
  server.get("/clients", async (request): Promise<ClientRow[]> => {
    const auth = await authorize(request, "CLIENTS_MANAGE", "CLIENT_REPORTS");
    const query = parse(z.object({ search: z.string().trim().max(120).optional(), status: status.optional() }), request.query);
    const where = { AND: [clientScope(auth), query.status ? { status: query.status } : {}] };
    const rows = await clientRows(where, new Date(), serviceScope(auth));
    return rows.filter((row) => matchesSearch(query.search, row.name, row.contactName, row.contactEmail, row.contactPhone));
  });

  server.get("/clients/:id", async (request): Promise<ClientDetail> => {
    const auth = await authorize(request, "CLIENTS_MANAGE", "CLIENT_REPORTS");
    return clientDetail(auth, parse(idParams, request.params).id, new Date());
  });

  server.post("/clients", async (request, reply): Promise<ClientDetail> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const input = parse(clientInput, request.body);
    const client = await transaction(async (tx) => {
      await takeTurn(tx);
      await assertNameFree(tx, input.name);
      return tx.client.create({ data: input, select: { id: true } });
    });
    await log(request, auth, client.id, `Dio de alta al cliente ${input.name}.`);
    reply.code(201);
    return clientDetail(auth, client.id, new Date());
  });

  server.put("/clients/:id", async (request): Promise<ClientDetail> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const { id } = parse(idParams, request.params);
    const input = parse(clientInput, request.body);
    const { before, after } = await transaction(async (tx) => {
      await takeTurn(tx);
      const current = await tx.client.findUnique({ where: { id } });
      if (!current) {
        throw notFound(NOT_FOUND);
      }
      if (normalizeText(input.name) !== normalizeText(current.name)) {
        await assertNameFree(tx, input.name, id);
      }
      return { before: current, after: await tx.client.update({ where: { id }, data: input }) };
    });
    const changes = fieldChanges(FIELDS, before, after);
    if (changes) {
      await log(request, auth, id, `Corrigió los datos de ${before.name}. ${changes}`);
    }
    return clientDetail(auth, id, new Date());
  });

  server.put("/clients/:id/status", async (request): Promise<Ok> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const { id } = parse(idParams, request.params);
    const input = parse(z.object({ status }), request.body);
    const archiving = input.status === "ARCHIVED";
    const returning = archiving ? [] : await archivedTogether(id);
    const { name, changed, services } = await transaction(async (tx) => {
      await takeTurn(tx);
      const current = await tx.client.findUnique({ where: { id }, select: { name: true, status: true } });
      if (!current) {
        throw notFound(NOT_FOUND);
      }
      if (current.status === input.status) {
        return { name: current.name, changed: false, services: [] };
      }
      const moved = await tx.service.findMany({
        where: archiving ? { clientId: id, status: "ACTIVE" } : { clientId: id, status: "ARCHIVED", id: { in: returning } },
        orderBy: { name: "asc" },
        select: { id: true, name: true }
      });
      await tx.client.update({ where: { id }, data: input });
      await tx.service.updateMany({ where: { id: { in: moved.map((service) => service.id) } }, data: input });
      return { name: current.name, changed: true, services: moved };
    });
    if (changed) {
      const serviceIds = services.map((service) => service.id);
      const names = listText(services.map((service) => service.name));
      const list = services.length === 0 ? "" : ` y ${services.length === 1 ? "su servicio" : "sus servicios"} ${names}`;
      await log(request, auth, id, `${archiving ? "Archivó" : "Activó otra vez"} al cliente ${name}${list}.`, {
        userIds: await peopleIn(serviceIds),
        ...(archiving ? { archivedServices: serviceIds } : {})
      });
    }
    // Se pone al día a la gente de todos sus servicios, por si la vez pasada se quedó a medias.
    const all = await getPrisma().service.findMany({ where: { clientId: id }, select: { id: true } });
    const userIds = await peopleIn(all.map((service) => service.id));
    await syncInBatches({ userIds, actorId: auth.userId, now: new Date() });
    return { ok: true };
  });

  server.delete("/clients/:id", async (request): Promise<Ok> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const { id } = parse(idParams, request.params);
    const client = await getPrisma().client.findUnique({
      where: { id },
      select: { name: true, _count: { select: { services: true, reports: true } } }
    });
    if (!client) {
      throw notFound(NOT_FOUND);
    }
    const { count } = await getPrisma().client.deleteMany({ where: { id, services: { none: {} }, reports: { none: {} } } });
    if (count === 0) {
      const { services, reports } = client._count;
      const history = [
        ...(services > 0 ? [plural(services, "servicio", "servicios")] : []),
        ...(reports > 0 ? [plural(reports, "reporte", "reportes")] : [])
      ];
      throw conflict(`${client.name} tiene ${listText(history)}. Archívalo para conservar su historia.`, "HAS_HISTORY");
    }
    await log(request, auth, id, `Eliminó al cliente ${client.name}, que no tenía servicios ni reportes.`);
    return { ok: true };
  });
}
