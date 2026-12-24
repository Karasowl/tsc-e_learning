/** Colaboradores: buscarlos, su expediente, darlos de alta y corregir sus datos. Contrato, sección 2. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ImportResult, MovePreview, Page, PersonCreated, PersonFile, PersonOption, PersonRow } from "../contract.js";
import { accessLink, trySendLink } from "../lib/access-links.js";
import { logAdminAction } from "../lib/audit.js";
import { authorize, authorizeStaff, isAdmin } from "../lib/auth.js";
import { changesText } from "../lib/changes.js";
import { dayField } from "../lib/day-input.js";
import { forbidden, idParams, optionalText, pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { emailField, employeeCodeField, phoneField } from "../lib/identity.js";
import { importInput } from "../lib/people-import-plan.js";
import { importPeople } from "../lib/people-import.js";
import {
  ROLE_LABEL,
  TRAINING_FILTERS,
  assertRolesAllowed,
  manageablePerson,
  nameField,
  personRows,
  personRowSelect,
  roleSchema,
  sortRoles,
  trainingFilter,
  visiblePerson
} from "../lib/people.js";
import { grantableRoles } from "../lib/permissions.js";
import { createPerson, previewMove, serviceText, updatePerson } from "../lib/person-changes.js";
import { personFile } from "../lib/person-file.js";
import { personScope } from "../lib/scope.js";
import { matchesSearch, peopleMatching } from "../lib/search.js";
import { listText, plural } from "../lib/text.js";
import { activeServicesSelect, currentService, personRef, personSelect } from "../lib/views.js";
import { registerPeopleAccessRoutes } from "./people-access.js";

const id = z.string().min(1).max(60);
const search = z.string().trim().max(120).optional();
const byName = [{ displayName: "asc" }, { id: "asc" }] satisfies Prisma.UserOrderByWithRelationInput[];

const listQuery = pageQuery.extend({
  search,
  role: roleSchema.optional(),
  status: z.enum(["ACTIVE", "INVITED", "DISABLED"]).optional(),
  serviceId: id.optional(),
  clientId: id.optional(),
  jobProfileId: id.optional(),
  training: z.enum(TRAINING_FILTERS).optional()
});

const MAX_OPTIONS = 50;
const optionsQuery = z.object({
  search,
  serviceId: id.optional(),
  courseId: id.optional(),
  exclude: z.literal("enrolled").optional(),
  role: roleSchema.or(z.literal("ANY")).default("STUDENT"),
  limit: z.coerce.number().int().min(1).default(20)
});

const personInput = z.object({
  name: nameField,
  email: emailField,
  phone: phoneField,
  employeeCode: employeeCodeField,
  jobProfileId: optionalText(60),
  jobTitle: optionalText(80),
  hiredAt: dayField,
  serviceId: optionalText(60),
  position: optionalText(80)
});
const moveQuery = personInput.pick({ serviceId: true, position: true, jobProfileId: true });
const newPersonInput = personInput.extend({ roles: z.array(roleSchema).min(1).max(4).default(["STUDENT"]).transform(sortRoles) });

export async function registerPeopleRoutes(server: FastifyInstance) {
  server.get("/people", async (request): Promise<Page<PersonRow>> => {
    const auth = await authorize(request, "PEOPLE_VIEW");
    const query = parse(listQuery, request.query);
    const now = new Date();
    const working: Prisma.ServiceAssignmentWhereInput = {
      endedAt: null,
      ...(query.serviceId ? { serviceId: query.serviceId } : {}),
      service: { status: "ACTIVE", ...(query.clientId ? { clientId: query.clientId } : {}) }
    };
    const where: Prisma.UserWhereInput = {
      AND: [
        personScope(auth),
        await peopleMatching(query.search),
        query.role ? { roles: { some: { role: query.role } } } : {},
        query.status ? { status: query.status } : {},
        query.serviceId || query.clientId ? { serviceAssignments: { some: working } } : {},
        query.jobProfileId ? { jobProfileId: query.jobProfileId } : {},
        query.training ? trainingFilter(query.training, now) : {}
      ]
    };
    const [people, total] = await Promise.all([
      getPrisma().user.findMany({ where, orderBy: byName, ...pageArgs(query), select: personRowSelect }),
      getPrisma().user.count({ where })
    ]);
    return pageResult(await personRows(people, now), total, query);
  });

  /**
   * Para escoger a quién asignar o citar. Un instructor encuentra a cualquier colaborador,
   * también fuera de su alcance, así que no trae contacto ni se puede buscar por él.
   */
  server.get("/people/options", async (request): Promise<PersonOption[]> => {
    const auth = await authorizeStaff(request);
    const query = parse(optionsQuery, request.query);
    if (query.role !== "STUDENT" && query.role !== "TEACHER" && !isAdmin(auth)) {
      throw forbidden();
    }
    const limit = Math.min(query.limit, MAX_OPTIONS);
    const enrolled = { courseId: query.courseId ?? "", status: { not: "SUSPENDED" } } satisfies Prisma.EnrollmentWhereInput;
    const found = await getPrisma().user.findMany({
      where: {
        AND: [
          await peopleMatching(query.search),
          { status: { not: "DISABLED" }, ...(query.role === "ANY" ? {} : { roles: { some: { role: query.role } } }) },
          query.serviceId ? { serviceAssignments: { some: { serviceId: query.serviceId, endedAt: null } } } : {},
          query.courseId ? { enrollments: query.exclude ? { none: enrolled } : { some: enrolled } } : {}
        ]
      },
      orderBy: byName,
      ...(query.search ? {} : { take: limit }),
      select: { id: true, displayName: true, employeeCode: true }
    });
    const ids = found.filter((person) => matchesSearch(query.search, person.displayName, person.employeeCode)).map((person) => person.id);
    const people = await getPrisma().user.findMany({
      where: { id: { in: ids.slice(0, limit) } },
      orderBy: byName,
      select: { ...personSelect, ...activeServicesSelect, employeeCode: true }
    });
    return people.map((person) => ({
      ...personRef(person),
      employeeCode: person.employeeCode,
      serviceName: currentService(person)?.name ?? null
    }));
  });

  server.post("/people", async (request, reply): Promise<PersonCreated> => {
    const auth = await authorize(request, "PEOPLE_MANAGE");
    const input = parse(newPersonInput, request.body);
    assertRolesAllowed(input.roles, grantableRoles(auth));
    const now = new Date();
    const { id: personId, link, assigned } = await createPerson(input, { auth, now });
    const people = await getPrisma().user.findMany({ where: { id: personId }, select: personRowSelect });
    const [data] = people;
    const [person] = await personRows(people, now);
    const emailSent = await trySendLink(data!, link, request.log);
    const service = data!.serviceAssignments[0]?.service;
    const place = service ? ` en ${serviceText(service)}` : "";
    const staff = input.roles.filter((role) => role !== "STUDENT").map((role) => ROLE_LABEL[role]);
    await logAdminAction({
      actorId: auth.userId,
      action: "USER_CREATED",
      summary: `Dio de alta a ${input.name}${place}${staff.length > 0 ? ` como ${listText(staff)}` : ""}.`,
      targetType: "USER",
      targetId: personId,
      logger: request.log
    });
    reply.code(201);
    return { person: person!, access: accessLink(data!, link, emailSent), assigned };
  });

  server.get("/people/:id", async (request): Promise<PersonFile> => {
    const auth = await authorize(request, "PEOPLE_VIEW");
    const person = await visiblePerson(auth, parse(idParams, request.params).id);
    return personFile(auth, person.id, new Date());
  });

  server.put("/people/:id", async (request): Promise<PersonFile> => {
    const auth = await authorize(request, "PEOPLE_MANAGE");
    // Regresa el expediente completo.
    await authorize(request, "PEOPLE_VIEW");
    const person = await manageablePerson(auth, parse(idParams, request.params).id);
    const input = parse(personInput, request.body);
    const now = new Date();
    const changes = await updatePerson(person, input, { auth, now });
    if (changes.length > 0) {
      await logAdminAction({
        actorId: auth.userId,
        action: "USER_UPDATED",
        summary: `Corrigió los datos de ${person.displayName}. ${changesText(changes)}`,
        targetType: "USER",
        targetId: person.id,
        logger: request.log
      });
    }
    return personFile(auth, person.id, now);
  });

  server.get("/people/:id/move", async (request): Promise<MovePreview> => {
    const auth = await authorize(request, "PEOPLE_MANAGE");
    const person = await manageablePerson(auth, parse(idParams, request.params).id);
    return previewMove(person, parse(moveQuery, request.query), { auth, now: new Date() });
  });

  server.post("/people/import", async (request): Promise<ImportResult> => {
    const auth = await authorize(request, "PEOPLE_MANAGE");
    const input = parse(importInput, request.body);
    const { result, changedIds, newServices } = await importPeople(auth, input, new Date());
    if (changedIds.length > 0) {
      const parts = [
        plural(result.created, "persona nueva", "personas nuevas"),
        plural(changedIds.length - result.created, "persona con cambios", "personas con cambios"),
        plural(result.failed, "renglón sin guardar", "renglones sin guardar")
      ];
      const services = newServices.length > 0 ? ` Servicios que se dieron de alta: ${listText(newServices)}.` : "";
      await logAdminAction({
        actorId: auth.userId,
        action: "USERS_IMPORTED",
        summary: `Subió un archivo de colaboradores: ${listText(parts)}.${services}`,
        metadata: { userIds: changedIds },
        logger: request.log
      });
    }
    return result;
  });

  await registerPeopleAccessRoutes(server);
}
