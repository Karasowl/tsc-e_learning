/** Servicios: sus datos, responsables, cursos que piden y la gente que trabaja ahí. */
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { CoveragePerson, Ok, ServiceDetail, ServiceLabel, ServiceRow } from "../contract.js";
import { logAdminAction } from "../lib/audit.js";
import { authorize, authorizeStaff, type AuthContext } from "../lib/auth.js";
import { syncInBatches, takeTurn } from "../lib/batches.js";
import { activeStaff, findCollaborators } from "../lib/collaborators.js";
import { blankToNull, fieldChanges } from "../lib/fields.js";
import { badRequest, conflict, idParams, notFound, parse } from "../lib/http.js";
import { transaction } from "../lib/notify.js";
import { serviceRows } from "../lib/rows.js";
import { assertServiceInScope, givableCourses, serviceScope } from "../lib/scope.js";
import { matchesSearch, normalizeText } from "../lib/search.js";
import { replaceCourses } from "../lib/service-courses.js";
import { serviceCoverage, serviceDetail } from "../lib/service-detail.js";
import { linkLabels, serviceLabels } from "../lib/service-labels.js";
import { assertCanMove, changePosition, joinService, leaveService, peopleIn } from "../lib/service-people.js";
import { assertClientActive, assertServiceNameFree } from "../lib/service-records.js";
import { listText, plural } from "../lib/text.js";

const id = z.string().min(1).max(60);
const search = z.string().trim().max(120).optional();
const status = z.enum(["ACTIVE", "ARCHIVED"]);
const position = blankToNull(80);

const serviceInput = z.object({
  name: z.string().trim().min(1).max(120),
  clientId: blankToNull(60).exactOptional(),
  address: blankToNull(240).exactOptional(),
  city: blankToNull(80).exactOptional(),
  serviceLine: blankToNull(80).exactOptional(),
  notes: blankToNull(2000).exactOptional()
});

const coursesInput = z.object({
  courses: z
    .array(
      z.object({
        courseId: id,
        dueDays: z.number().int().min(1).max(365).nullable().default(null),
        positions: z
          .array(z.string().trim().min(1).max(80))
          .max(20)
          .default([])
          .transform((names) => [...new Map(names.map((name) => [normalizeText(name), name])).values()])
      })
    )
    .max(100)
    .refine((items) => new Set(items.map((item) => item.courseId)).size === items.length, "Hay un curso repetido en la lista.")
});

const peopleInput = z.object({
  userIds: z.array(id).min(1).max(1000),
  position: position.exactOptional(),
  move: z.boolean().default(false)
});

const labelsInput = z.object({
  labels: z
    .array(z.object({ label: z.string().trim().min(1).max(200), serviceId: blankToNull(60).exactOptional(), clientId: blankToNull(60).exactOptional() }))
    .min(1)
    .max(200)
});

const FIELDS = [
  ["name", "Nombre"],
  ["client", "Cliente"],
  ["address", "Dirección"],
  ["city", "Ciudad"],
  ["serviceLine", "Línea de servicio"],
  ["notes", "Notas"]
] as const;

const personParams = z.object({ id, userId: id });

const NOT_FOUND = "No encontramos ese servicio.";

/** Anota un cambio en un servicio. Con `userIds` sale también en la historia de cada persona. */
function log(
  request: FastifyRequest,
  actor: AuthContext,
  action: "SERVICE_CHANGED" | "SERVICE_PEOPLE_CHANGED",
  serviceId: string,
  summary: string,
  userIds?: string[]
): Promise<void> {
  return logAdminAction({
    actorId: actor.userId,
    action,
    summary,
    targetType: "SERVICE",
    targetId: serviceId,
    ...(userIds ? { metadata: { userIds } } : {}),
    logger: request.log
  });
}

export async function registerServiceRoutes(server: FastifyInstance) {
  server.get("/services", async (request): Promise<ServiceRow[]> => {
    const auth = await authorizeStaff(request);
    const query = parse(z.object({ search, clientId: id.optional(), status: status.optional() }), request.query);
    const rows = await serviceRows(
      {
        AND: [
          serviceScope(auth),
          query.clientId ? { clientId: query.clientId } : {},
          query.status ? { status: query.status } : {}
        ]
      },
      new Date()
    );
    return rows.filter((row) =>
      matchesSearch(query.search, row.name, row.client?.name, row.city, row.address, row.serviceLine, ...row.managers.map((person) => person.name))
    );
  });

  server.get("/services/labels", async (request): Promise<ServiceLabel[]> => {
    await authorize(request, "CLIENTS_MANAGE");
    return serviceLabels();
  });

  server.get("/services/:id", async (request): Promise<ServiceDetail> => {
    const auth = await authorizeStaff(request);
    return serviceDetail(auth, parse(idParams, request.params).id, new Date());
  });

  server.get("/services/:id/coverage", async (request): Promise<CoveragePerson[]> => {
    const auth = await authorizeStaff(request);
    const service = parse(idParams, request.params);
    const query = parse(z.object({ search }), request.query);
    await assertServiceInScope(auth, service.id);
    return serviceCoverage(service.id, query.search, new Date());
  });

  // -------------------------------------------------------------------------
  // Datos, estado y responsables
  // -------------------------------------------------------------------------

  server.post("/services", async (request, reply): Promise<ServiceDetail> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const input = parse(serviceInput, request.body);
    const clientId = input.clientId ?? null;
    const service = await transaction(async (tx) => {
      await takeTurn(tx);
      await assertClientActive(tx, clientId);
      await assertServiceNameFree(tx, { name: input.name, clientId });
      return tx.service.create({ data: input, select: { id: true, client: { select: { name: true } } } });
    });
    const owner = service.client ? `, de ${service.client.name}` : "";
    await log(request, auth, "SERVICE_CHANGED", service.id, `Dio de alta el servicio ${input.name}${owner}.`);
    reply.code(201);
    return serviceDetail(auth, service.id, new Date());
  });

  server.put("/services/:id", async (request): Promise<ServiceDetail> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const service = parse(idParams, request.params);
    const input = parse(serviceInput, request.body);
    const select = {
      name: true,
      address: true,
      city: true,
      serviceLine: true,
      notes: true,
      clientId: true,
      client: { select: { name: true } }
    } as const;
    const { before, after } = await transaction(async (tx) => {
      await takeTurn(tx);
      const current = await tx.service.findUnique({ where: { id: service.id }, select });
      if (!current) {
        throw notFound(NOT_FOUND);
      }
      const clientId = input.clientId === undefined ? current.clientId : input.clientId;
      if (clientId !== current.clientId) {
        await assertClientActive(tx, clientId);
      }
      if (clientId !== current.clientId || normalizeText(input.name) !== normalizeText(current.name)) {
        await assertServiceNameFree(tx, { name: input.name, clientId, exceptId: service.id });
      }
      return { before: current, after: await tx.service.update({ where: { id: service.id }, data: input, select }) };
    });
    const values = (row: typeof before) => ({ ...row, client: row.client?.name ?? null });
    const changes = fieldChanges(FIELDS, values(before), values(after));
    if (changes) {
      await log(request, auth, "SERVICE_CHANGED", service.id, `Corrigió el servicio ${before.name}. ${changes}`);
    }
    return serviceDetail(auth, service.id, new Date());
  });

  server.put("/services/:id/status", async (request): Promise<Ok> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const service = parse(idParams, request.params);
    const input = parse(z.object({ status }), request.body);
    const { name, changed } = await transaction(async (tx) => {
      await takeTurn(tx);
      const current = await tx.service.findUnique({
        where: { id: service.id },
        select: { name: true, status: true, client: { select: { name: true, status: true } } }
      });
      if (!current) {
        throw notFound(NOT_FOUND);
      }
      if (input.status === "ACTIVE" && current.client?.status === "ARCHIVED") {
        throw conflict(`${current.client.name} está archivado. Activa primero al cliente.`, "CLIENT_ARCHIVED");
      }
      if (current.status !== input.status) {
        await tx.service.update({ where: { id: service.id }, data: input });
      }
      return { name: current.name, changed: current.status !== input.status };
    });
    const userIds = await peopleIn([service.id]);
    if (changed) {
      const people = plural(userIds.length, "persona", "personas");
      const summary =
        input.status === "ARCHIVED"
          ? `Archivó el servicio ${name}. Sus cursos dejaron de pedirse a ${people}.`
          : `Activó otra vez el servicio ${name}, con ${people}.`;
      await log(request, auth, "SERVICE_CHANGED", service.id, summary, userIds);
    }
    // Se pone al día aunque ya estuviera en ese estado, por si la vez pasada se quedó a medias.
    await syncInBatches({ userIds, actorId: auth.userId, now: new Date() });
    return { ok: true };
  });

  server.put("/services/:id/managers", async (request): Promise<ServiceDetail> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const service = parse(idParams, request.params);
    const input = parse(z.object({ userIds: z.array(id).max(20) }), request.body);
    const wanted = [...new Set(input.userIds)];
    const now = new Date();
    const staff = await getPrisma().user.findMany({
      where: { id: { in: wanted }, ...activeStaff },
      select: { id: true, displayName: true }
    });
    if (staff.length < wanted.length) {
      const message = "Los responsables tienen que ser instructores o administradores con la cuenta activa. Revisa la lista.";
      throw badRequest(message, { userIds: message });
    }
    const { name, before } = await transaction(async (tx) => {
      await takeTurn(tx);
      const current = await tx.service.findUnique({
        where: { id: service.id },
        select: { name: true, managers: { orderBy: { createdAt: "asc" }, select: { userId: true, user: { select: { displayName: true } } } } }
      });
      if (!current) {
        throw notFound(NOT_FOUND);
      }
      if (current.managers.map((item) => item.userId).join() !== wanted.join()) {
        await tx.serviceManager.deleteMany({ where: { serviceId: service.id } });
        // El primero de la lista es a quien le llegan los refuerzos, así que se guarda el orden.
        await tx.serviceManager.createMany({
          data: wanted.map((userId, index) => ({ serviceId: service.id, userId, createdAt: new Date(now.getTime() + index) }))
        });
      }
      return { name: current.name, before: current.managers };
    });
    const nameOf = new Map(staff.map((person) => [person.id, person.displayName]));
    const names = (list: string[]) => (list.length > 0 ? listText(list) : "nadie");
    const [old, next] = [names(before.map((item) => item.user.displayName)), names(wanted.map((userId) => nameOf.get(userId)!))];
    if (old !== next) {
      const summary = `Cambió a los responsables de ${name}: antes ${old}, ahora ${next}.`;
      const touched = [...new Set([...before.map((item) => item.userId), ...wanted])];
      await log(request, auth, "SERVICE_CHANGED", service.id, summary, touched);
    }
    return serviceDetail(auth, service.id, now);
  });

  // -------------------------------------------------------------------------
  // Cursos que pide
  // -------------------------------------------------------------------------

  server.put("/services/:id/courses", async (request): Promise<{ service: ServiceDetail; assigned: number }> => {
    const auth = await authorize(request, "CLIENTS_MANAGE", "ASSIGNMENTS_MANAGE");
    const service = parse(idParams, request.params);
    const { courses } = parse(coursesInput, request.body);
    await assertServiceInScope(auth, service.id);
    const now = new Date();
    const userIds = await peopleIn([service.id]);
    const { name, changes } = await replaceCourses({ serviceId: service.id, courses, givable: await givableCourses(auth), now });
    if (changes) {
      await log(request, auth, "SERVICE_CHANGED", service.id, `En los cursos que pide ${name}: ${changes}.`, userIds);
    }
    // También si la lista quedó igual, por si la vez pasada no terminó de asignarse.
    const assigned = await syncInBatches({ userIds, actorId: auth.userId, now });
    return { service: await serviceDetail(auth, service.id, now), assigned };
  });

  // -------------------------------------------------------------------------
  // Gente
  // -------------------------------------------------------------------------

  server.post("/services/:id/people", async (request): Promise<{ service: ServiceDetail; assigned: number }> => {
    const auth = await authorize(request, "CLIENTS_MANAGE", "ASSIGNMENTS_MANAGE");
    const service = parse(idParams, request.params);
    const input = parse(peopleInput, request.body);
    await assertServiceInScope(auth, service.id);
    const people = await findCollaborators(input.userIds);
    const userIds = people.map((person) => person.id);
    const target = await getPrisma().service.findUniqueOrThrow({ where: { id: service.id }, select: { name: true, status: true } });
    if (target.status === "ARCHIVED") {
      throw conflict("Este servicio está archivado. Actívalo para agregar gente.", "SERVICE_ARCHIVED");
    }
    if (input.move) {
      await assertCanMove(auth, { serviceId: service.id, userIds });
    }
    const now = new Date();
    const result = await joinService({
      serviceId: service.id,
      userIds,
      position: input.position ?? null,
      move: input.move,
      actorId: auth.userId,
      now
    });
    if (result.joined.length > 0 || result.left.length > 0) {
      const joined = new Set(result.joined);
      const names = people.filter((person) => joined.has(person.id)).map((person) => person.displayName);
      const entered = `Agregó a ${listText(names, 5)} a ${target.name}${input.position ? ` como ${input.position}` : ""}.`;
      const left = `Sacó de ${listText(result.left)} a quienes se quedan solo en ${target.name}.`;
      const summary = [...(names.length > 0 ? [entered] : []), ...(result.left.length > 0 ? [left] : [])].join(" ");
      await log(request, auth, "SERVICE_PEOPLE_CHANGED", service.id, summary, result.left.length > 0 ? userIds : result.joined);
    }
    return { service: await serviceDetail(auth, service.id, now), assigned: result.assigned };
  });

  server.put("/services/:id/people/:userId", async (request): Promise<ServiceDetail> => {
    const auth = await authorize(request, "CLIENTS_MANAGE", "ASSIGNMENTS_MANAGE");
    const params = parse(personParams, request.params);
    const input = parse(z.object({ position }), request.body);
    await assertServiceInScope(auth, params.id);
    const now = new Date();
    const changed = await changePosition({ serviceId: params.id, userId: params.userId, ...input, actorId: auth.userId, now });
    if (!changed) {
      throw notFound("Esa persona ya no trabaja en este servicio. Actualiza la pantalla.");
    }
    const detail = await serviceDetail(auth, params.id, now);
    if (changed.before !== input.position) {
      const summary = `Cambió el puesto de ${changed.name} en ${detail.name}: antes ${changed.before ?? "sin puesto"}, ahora ${input.position ?? "sin puesto"}.`;
      await log(request, auth, "SERVICE_PEOPLE_CHANGED", params.id, summary, [params.userId]);
    }
    return detail;
  });

  server.delete("/services/:id/people/:userId", async (request): Promise<ServiceDetail> => {
    const auth = await authorize(request, "CLIENTS_MANAGE", "ASSIGNMENTS_MANAGE");
    const params = parse(personParams, request.params);
    await assertServiceInScope(auth, params.id);
    const now = new Date();
    const left = await leaveService({ serviceId: params.id, userId: params.userId, actorId: auth.userId, now });
    const detail = await serviceDetail(auth, params.id, now);
    if (left) {
      const person = await getPrisma().user.findUniqueOrThrow({ where: { id: params.userId }, select: { displayName: true } });
      await log(request, auth, "SERVICE_PEOPLE_CHANGED", params.id, `Sacó a ${person.displayName} de ${detail.name}.`, [params.userId]);
    }
    return detail;
  });

  // -------------------------------------------------------------------------
  // Servicios escritos a mano
  // -------------------------------------------------------------------------

  server.post("/services/from-labels", async (request): Promise<{ services: number; people: number }> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const { labels } = parse(labelsInput, request.body);
    const linked = (await linkLabels({ labels, actorId: auth.userId, now: new Date() })).filter((item) => item.people.length > 0);
    for (const item of linked) {
      const people = plural(item.people.length, "persona", "personas");
      const summary = item.created
        ? `Dio de alta el servicio ${item.name} con ${people}, por el nombre que traían escrito a mano.`
        : `Agregó a ${people} a ${item.name}, por el nombre que traían escrito a mano: ${item.label}.`;
      await log(request, auth, "SERVICE_PEOPLE_CHANGED", item.serviceId, summary, item.people);
    }
    return { services: linked.length, people: linked.reduce((sum, item) => sum + item.people.length, 0) };
  });
}
