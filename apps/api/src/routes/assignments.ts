/** Asignaciones: quién tiene qué curso, asignar a mucha gente y cambiar varias a la vez. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AssignmentsPage, AssignReach, AssignResult, BulkResult } from "../contract.js";
import { assignCourses, assignMessage, countReceivers } from "../lib/assign-courses.js";
import { actionMessage, actionSummary } from "../lib/assignment-action-texts.js";
import { runAction, type ActionInput } from "../lib/assignment-actions.js";
import { assignmentWhere } from "../lib/assignment-filters.js";
import { logAdminAction } from "../lib/audit.js";
import { authorize, authorizeStaff, isAdmin, type AuthContext } from "../lib/auth.js";
import { granted } from "../lib/batches.js";
import { activeCollaborators, findCollaborators, type Collaborator } from "../lib/collaborators.js";
import { dayField } from "../lib/day-input.js";
import { trainerFor } from "../lib/give-training.js";
import { badRequest, forbidden, notFound, optionalText, pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { assertCanGive, serviceScope } from "../lib/scope.js";
import { listText, plural } from "../lib/text.js";
import { endOfLocalDay, formatShortDate, startOfLocalDay } from "../lib/time.js";
import { TRAINING_STATUSES, trainingStatusWhere } from "../lib/training-status.js";
import { assignmentRow, assignmentSelect } from "../lib/views.js";

const id = z.string().min(1).max(60);

const listQuery = pageQuery.extend({
  search: z.string().trim().max(120).optional(),
  courseId: id.optional(),
  userId: id.optional(),
  serviceId: id.optional(),
  clientId: id.optional(),
  status: z.enum(TRAINING_STATUSES).optional(),
  due: z.enum(["WEEK", "EXPIRING"]).optional()
});

/** Lo último que se asignó primero. Al buscar lo que se vence, lo que se vence antes. */
const ORDER = {
  LATEST: { enrolledAt: "desc" },
  WEEK: { expiresAt: "asc" },
  EXPIRING: { accreditedUntil: "asc" }
} satisfies Record<string, Prisma.EnrollmentOrderByWithRelationInput>;

const assignInput = z.object({
  courseIds: z.array(id).min(1).max(20),
  userIds: z.array(id).max(2000).default([]),
  serviceIds: z.array(id).max(200).default([]),
  everyone: z.boolean().default(false),
  dueDays: z.number().int().min(1).max(365).nullish(),
  dueAt: dayField,
  trainedAt: dayField
});
type AssignInput = z.output<typeof assignInput>;

const idList = (max: number) =>
  z
    .string()
    .default("")
    .transform((text) => text.split(",").filter(Boolean))
    .pipe(z.array(id).max(max));
const reachQuery = z.object({
  courseIds: idList(20),
  userIds: idList(200),
  serviceIds: idList(200),
  everyone: z.string().max(5).optional()
});

/** Más que esto de una vez deja esperando a los demás. */
const MAX_ASSIGNMENTS = 10_000;

const bulkInput = z.object({
  ids: z.array(id).min(1).max(1000),
  action: z.enum(["EXTEND", "PAUSE", "RESUME", "REMOVE", "RENEW", "REMIND", "MARK_TRAINED"]),
  dueAt: dayField,
  trainedAt: dayField,
  reason: optionalText(300)
});

function assertNotPast(dueAt: Date | null | undefined, now: Date): void {
  if (dueAt && endOfLocalDay(dueAt) < now) {
    throw badRequest("La fecha límite ya pasó. Elige una de hoy en adelante.", { dueAt: "Elige de hoy en adelante." });
  }
}

/** Cuándo tomaron la capacitación. El calendario manda el día a mediodía, y el de hoy no puede quedar en el futuro. */
function trainingMoment(trainedAt: Date, now: Date): Date {
  if (startOfLocalDay(trainedAt) > now) {
    throw badRequest("Ese día todavía no llega. Elige cuándo tomaron la capacitación.", { trainedAt: "Elige de hoy hacia atrás." });
  }
  return trainedAt > now ? now : trainedAt;
}

async function findCourses(courseIds: string[]) {
  const wanted = [...new Set(courseIds)];
  const courses = await getPrisma().course.findMany({
    where: { id: { in: wanted } },
    orderBy: [{ title: "asc" }, { id: "asc" }],
    select: { id: true, title: true, status: true, teacherId: true }
  });
  if (courses.length < wanted.length) {
    throw notFound("Uno de los cursos que elegiste ya no existe. Actualiza la pantalla y elige otra vez.");
  }
  return courses;
}

/** A quiénes les toca: personas sueltas, la gente que hoy trabaja en esos servicios o toda la empresa. */
async function findPeople(auth: AuthContext, input: Pick<AssignInput, "everyone" | "userIds" | "serviceIds">): Promise<Collaborator[]> {
  const prisma = getPrisma();
  const active = (where: Prisma.UserWhereInput) =>
    prisma.user.findMany({
      where: { AND: [activeCollaborators, where] },
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      select: { id: true, displayName: true }
    });
  if (input.everyone) {
    if (!isAdmin(auth)) {
      throw forbidden("Solo la administración asigna un curso a toda la empresa. Elige personas o uno de tus servicios.");
    }
    return active({});
  }
  if (input.userIds.length + input.serviceIds.length === 0) {
    throw badRequest("Elige a quién se lo vas a asignar.", { userIds: "Elige al menos a una persona o un servicio." });
  }
  const serviceIds = [...new Set(input.serviceIds)];
  const services = await prisma.service.count({ where: { AND: [{ id: { in: serviceIds }, status: "ACTIVE" }, serviceScope(auth)] } });
  if (services < serviceIds.length) {
    throw notFound("Uno de los servicios que elegiste ya no está disponible. Actualiza la pantalla y elige otra vez.");
  }
  const [chosen, team] = await Promise.all([
    findCollaborators(input.userIds),
    active({ serviceAssignments: { some: { endedAt: null, serviceId: { in: serviceIds } } } })
  ]);
  return [...new Map([...chosen, ...team].map((person) => [person.id, person])).values()];
}

/** ", con fecha límite 5 ene 2027". Vacío si vale el plazo de cada curso. */
function deadlineText({ dueAt, dueDays }: AssignInput): string {
  if (dueAt) {
    return `, con fecha límite ${formatShortDate(dueAt)}`;
  }
  return dueDays === undefined ? "" : dueDays === null ? ", sin fecha límite" : `, con ${plural(dueDays, "día", "días")} de plazo`;
}

export async function registerAssignmentRoutes(server: FastifyInstance) {
  server.get("/assignments", async (request): Promise<AssignmentsPage> => {
    const auth = await authorizeStaff(request);
    const query = parse(listQuery, request.query);
    const prisma = getPrisma();
    const now = new Date();
    const where = await assignmentWhere(auth, query, now);
    const counts: AssignmentsPage["counts"] = {
      NOT_STARTED: 0,
      IN_PROGRESS: 0,
      WAITING_SESSION: 0,
      REINFORCEMENT: 0,
      OVERDUE: 0,
      COMPLETED: 0,
      EXPIRED: 0,
      SUSPENDED: 0
    };
    const [rows] = await Promise.all([
      prisma.enrollment.findMany({
        where: query.status ? { AND: [where, trainingStatusWhere(query.status, now)] } : where,
        orderBy: [ORDER[query.due ?? "LATEST"], { id: "asc" }],
        ...pageArgs(query),
        select: assignmentSelect
      }),
      ...TRAINING_STATUSES.map(async (status) => {
        counts[status] = await prisma.enrollment.count({ where: { AND: [where, trainingStatusWhere(status, now)] } });
      })
    ]);
    // Los estados no se enciman y no dejan a nadie fuera: juntos son el total.
    const total = query.status ? counts[query.status] : TRAINING_STATUSES.reduce((sum, status) => sum + counts[status], 0);
    return { ...pageResult(rows.map((row) => assignmentRow(row, now)), total, query), counts };
  });

  server.get("/assignments/reach", async (request): Promise<AssignReach> => {
    const auth = await authorize(request, "ASSIGNMENTS_MANAGE");
    const query = parse(reachQuery, request.query);
    const [courses, people] = [await findCourses(query.courseIds), await findPeople(auth, { ...query, everyone: query.everyone === "1" })];
    const userIds = people.map((person) => person.id);
    await assertCanGive(getPrisma(), auth, courses, userIds);
    const given = courses.filter((course) => course.status === "PUBLISHED").map((course) => course.id);
    return { people: people.length, receive: await countReceivers(userIds, given, new Date()) };
  });

  server.post("/assignments", async (request): Promise<AssignResult> => {
    const auth = await authorize(request, "ASSIGNMENTS_MANAGE");
    const input = parse(assignInput, request.body);
    const now = new Date();
    assertNotPast(input.dueAt, now);
    if (input.trainedAt) {
      // Registrar una capacitación abre el examen, y eso pide su propio permiso.
      await authorize(request, "TRAINING_RELEASE");
    }
    const trainedAt = input.trainedAt ? trainingMoment(input.trainedAt, now) : null;
    const [courses, people] = [await findCourses(input.courseIds), await findPeople(auth, input)];
    await assertCanGive(getPrisma(), auth, courses, people.map((person) => person.id));
    if (people.length === 0) {
      throw badRequest("Ahí todavía no trabaja nadie. Agrega primero a su gente.", { serviceIds: "Todavía no tiene gente." });
    }
    if (people.length * courses.length > MAX_ASSIGNMENTS) {
      throw badRequest("Son demasiadas asignaciones de una vez. Elige menos cursos o menos gente.");
    }

    const userIds = people.map((person) => person.id);
    const { trained, ...result } = await assignCourses({
      userIds,
      courses: courses.map((course) => ({ id: course.id, trainedById: trainerFor(auth, course) })),
      dueDays: input.dueDays,
      dueAt: input.dueAt ?? undefined,
      trainedAt,
      actorId: auth.userId,
      now
    });
    const given = courses.filter((course) => course.status === "PUBLISHED");
    if (granted(result) + trained > 0) {
      const who = people.length === 1 ? people[0]!.displayName : `${people.length} personas`;
      const training = trainedAt ? ` Registró que tomaron la capacitación en sitio el ${formatShortDate(trainedAt)}.` : "";
      await logAdminAction({
        actorId: auth.userId,
        action: "ENROLLMENT_GRANTED",
        summary: `Asignó ${listText(given.map((course) => course.title), 5)} a ${who}${deadlineText(input)}.${training}`,
        targetType: "ENROLLMENT",
        metadata: { userIds, courseIds: given.map((course) => course.id) },
        logger: request.log
      });
    }
    const message = assignMessage({
      people: people.map((person) => person.displayName),
      published: given.map((course) => course.title),
      result: { ...result, trained }
    });
    return { ...result, message };
  });

  server.post("/assignments/bulk", async (request): Promise<BulkResult> => {
    const auth = await authorize(request, "ASSIGNMENTS_MANAGE", "TRAINING_RELEASE");
    const { ids, action, ...input } = parse(bulkInput, request.body);
    await authorize(request, action === "MARK_TRAINED" ? "TRAINING_RELEASE" : "ASSIGNMENTS_MANAGE");
    const now = new Date();
    assertNotPast(input.dueAt, now);
    if (action === "EXTEND" && !input.dueAt) {
      throw badRequest("Elige la nueva fecha límite.", { dueAt: "Falta este dato." });
    }
    const change: ActionInput = {
      auth,
      dueAt: input.dueAt,
      trainedAt: input.trainedAt ? trainingMoment(input.trainedAt, now) : now,
      reason: input.reason ?? null,
      now
    };

    const wanted = [...new Set(ids)];
    const outcome = await runAction(action, wanted, change);
    const rows = [...outcome.done, ...outcome.paused];
    if (rows.length > 0) {
      await logAdminAction({
        actorId: auth.userId,
        action: action === "REMOVE" ? "ENROLLMENT_REVOKED" : "ENROLLMENT_BULK_UPDATED",
        summary: actionSummary(action, outcome, change),
        targetType: "ENROLLMENT",
        metadata: {
          userIds: [...new Set(rows.map((row) => row.user.id))],
          courseIds: [...new Set(rows.map((row) => row.course.id))]
        },
        logger: request.log
      });
    }
    const skipped = wanted.length - rows.length;
    return { updated: rows.length, skipped, message: actionMessage(action, outcome, skipped, change) };
  });
}
