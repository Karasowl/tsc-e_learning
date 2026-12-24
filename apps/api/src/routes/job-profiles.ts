/** Puestos de operación, los cursos que pide cada uno y quién está listo para subir. Contrato, sección 3. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AssignReach, JobProfile, Ok, ProfileReadiness } from "../contract.js";
import { countReceivers } from "../lib/assign-courses.js";
import { logAdminAction } from "../lib/audit.js";
import { authorize, authorizeStaff } from "../lib/auth.js";
import { syncInBatches, takeTurn } from "../lib/batches.js";
import { changed, changesText } from "../lib/changes.js";
import { activeCollaborators } from "../lib/collaborators.js";
import { duplicate } from "../lib/fields.js";
import { badRequest, conflict, idList, idParams, notFound, optionalText, parse } from "../lib/http.js";
import { transaction, type Db } from "../lib/notify.js";
import { profileReadiness } from "../lib/profile-readiness.js";
import { normalizeText } from "../lib/search.js";
import { listText, plural } from "../lib/text.js";
import { courseRef, courseSelect } from "../lib/views.js";

const NOT_FOUND = "No encontramos ese puesto.";

const profileInput = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .transform((value) => value.replace(/\s+/g, " ")),
  description: optionalText(500),
  level: z.number().int().min(0).max(100),
  active: z.boolean().optional(),
  courseIds: z
    .array(z.string().min(1).max(60))
    .max(100)
    .transform((ids) => [...new Set(ids)])
});
type ProfileInput = z.output<typeof profileInput>;
const reachQuery = z.object({ courseIds: idList(100) });

const profileSelect = {
  id: true,
  name: true,
  description: true,
  level: true,
  active: true,
  courses: { orderBy: { createdAt: "asc" }, select: { course: { select: { ...courseSelect, status: true } } } },
  _count: { select: { users: { where: { status: { not: "DISABLED" } } } } }
} satisfies Prisma.JobProfileSelect;
type ProfileData = Prisma.JobProfileGetPayload<{ select: typeof profileSelect }>;

function toProfile({ _count, courses, ...profile }: ProfileData): JobProfile {
  return {
    ...profile,
    courses: courses.map(({ course }) => ({ ...courseRef(course), status: course.status })),
    people: _count.users
  };
}

/** Revisa el nombre y los cursos. Se llama con el turno tomado, para que dos altas a la vez no se cuelen. */
async function checkInput(tx: Db, input: ProfileInput, before: ProfileData | null): Promise<void> {
  const [others, courses] = await Promise.all([
    tx.jobProfile.findMany({ where: before ? { id: { not: before.id } } : {}, select: { name: true } }),
    tx.course.findMany({ where: { id: { in: input.courseIds } }, select: { id: true, title: true, status: true } })
  ]);
  if (others.some((other) => normalizeText(other.name) === normalizeText(input.name))) {
    throw duplicate("name", "Ya hay un puesto con ese nombre.");
  }
  if (courses.length < input.courseIds.length) {
    const message = "Uno de los cursos que elegiste ya no existe. Actualiza la pantalla y elige otra vez.";
    throw badRequest(message, { courseIds: message });
  }
  const had = new Set(before?.courses.map(({ course }) => course.id));
  const archived = courses.filter((course) => course.status === "ARCHIVED" && !had.has(course.id));
  if (archived.length > 0) {
    const message = `${listText(archived.map((course) => course.title))} ${archived.length === 1 ? "está archivado" : "están archivados"}. Elige otro curso.`;
    throw badRequest(message, { courseIds: message });
  }
}

/** El orden en que vienen es el orden en que se ven. */
const courseRows = (profileId: string, courseIds: string[], now: Date) =>
  courseIds.map((courseId, index) => ({ profileId, courseId, createdAt: new Date(now.getTime() + index) }));

/**
 * Los servicios piden cursos a un puesto por su nombre. Si el puesto cambia de nombre, también
 * ahí, para que a nadie se le retiren sus cursos.
 */
async function renameEverywhere(tx: Db, from: string, to: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE "ServiceCourse" SET positions = ARRAY(
      SELECT CASE WHEN lower(trim(item)) = lower(${from}) THEN ${to} ELSE item END
      FROM unnest(positions) WITH ORDINALITY AS list(item, place) ORDER BY place
    )
    WHERE EXISTS (SELECT 1 FROM unnest(positions) AS item WHERE lower(trim(item)) = lower(${from}))`;
  await tx.$executeRaw`
    UPDATE "ServiceAssignment" SET position = ${to} WHERE "endedAt" IS NULL AND lower(trim(position)) = lower(${from})`;
}

function describeChanges(before: JobProfile, after: JobProfile): string {
  const courses = (profile: JobProfile) => (profile.courses.length > 0 ? listText(profile.courses.map((course) => course.title)) : null);
  return changesText(
    changed([
      { label: "Nombre", before: before.name, after: after.name },
      { label: "Descripción", before: before.description, after: after.description },
      { label: "Nivel", before: String(before.level), after: String(after.level) },
      { label: "En uso", before: before.active ? "sí" : "no", after: after.active ? "sí" : "no" },
      { label: "Cursos", before: courses(before), after: courses(after) }
    ])
  );
}

export async function registerJobProfileRoutes(server: FastifyInstance) {
  server.get("/job-profiles", async (request): Promise<JobProfile[]> => {
    await authorizeStaff(request);
    const profiles = await getPrisma().jobProfile.findMany({ orderBy: [{ level: "asc" }, { name: "asc" }], select: profileSelect });
    return profiles.map(toProfile);
  });

  server.post("/job-profiles", async (request, reply): Promise<JobProfile> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const input = parse(profileInput, request.body);
    const { courseIds, ...data } = input;
    const now = new Date();
    const created = await transaction(async (tx) => {
      await takeTurn(tx);
      await checkInput(tx, input, null);
      const { id } = await tx.jobProfile.create({
        data: { ...data, description: data.description ?? null, active: data.active ?? true },
        select: { id: true }
      });
      await tx.jobProfileCourse.createMany({ data: courseRows(id, courseIds, now) });
      return tx.jobProfile.findUniqueOrThrow({ where: { id }, select: profileSelect });
    });
    const profile = toProfile(created);
    const courses = profile.courses.length > 0 ? ` Pide ${listText(profile.courses.map((course) => course.title))}.` : "";
    await logAdminAction({
      actorId: auth.userId,
      action: "JOB_PROFILE_CHANGED",
      summary: `Dio de alta el puesto ${profile.name}, nivel ${profile.level}.${courses}`,
      targetType: "JOB_PROFILE",
      targetId: profile.id,
      logger: request.log
    });
    reply.code(201);
    return profile;
  });

  server.put("/job-profiles/:id", async (request): Promise<JobProfile> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const { id } = parse(idParams, request.params);
    const input = parse(profileInput, request.body);
    const { courseIds, ...data } = input;
    const now = new Date();
    const { before, after } = await transaction(async (tx) => {
      await takeTurn(tx);
      const current = await tx.jobProfile.findUnique({ where: { id }, select: profileSelect });
      if (!current) {
        throw notFound(NOT_FOUND);
      }
      await checkInput(tx, input, current);
      await tx.jobProfile.update({
        where: { id },
        data: {
          name: data.name,
          level: data.level,
          description: data.description === undefined ? current.description : data.description,
          active: data.active ?? current.active
        }
      });
      if (courseIds.join() !== current.courses.map(({ course }) => course.id).join()) {
        await tx.jobProfileCourse.deleteMany({ where: { profileId: id } });
        await tx.jobProfileCourse.createMany({ data: courseRows(id, courseIds, now) });
      }
      if (data.name !== current.name) {
        await renameEverywhere(tx, current.name, data.name);
      }
      return { before: toProfile(current), after: toProfile(await tx.jobProfile.findUniqueOrThrow({ where: { id }, select: profileSelect })) };
    });
    const people = await getPrisma().user.findMany({ where: { jobProfileId: id, status: { not: "DISABLED" } }, select: { id: true } });
    const userIds = people.map((person) => person.id);
    const changes = describeChanges(before, after);
    if (changes) {
      const reach = userIds.length > 0 ? ` Con ese puesto: ${plural(userIds.length, "persona", "personas")}.` : "";
      await logAdminAction({
        actorId: auth.userId,
        action: "JOB_PROFILE_CHANGED",
        summary: `Cambió el puesto ${before.name}. ${changes}${reach}`,
        targetType: "JOB_PROFILE",
        targetId: id,
        metadata: { userIds },
        logger: request.log
      });
    }
    // También si quedó igual, por si la vez pasada no terminó de asignarse.
    await syncInBatches({ userIds, actorId: auth.userId, now });
    return after;
  });

  server.delete("/job-profiles/:id", async (request): Promise<Ok> => {
    const auth = await authorize(request, "CLIENTS_MANAGE");
    const { id } = parse(idParams, request.params);
    const profile = await getPrisma().jobProfile.findUnique({ where: { id }, select: { name: true } });
    if (!profile) {
      throw notFound(NOT_FOUND);
    }
    const { count } = await getPrisma().jobProfile.deleteMany({ where: { id, users: { none: {} } } });
    if (count === 0) {
      const [people, suspended] = await Promise.all([
        getPrisma().user.count({ where: { jobProfileId: id } }),
        getPrisma().user.count({ where: { jobProfileId: id, status: "DISABLED" } })
      ]);
      const counting = suspended > 0 ? `, contando ${plural(suspended, "suspendida", "suspendidas")}` : "";
      throw conflict(
        `${plural(people, "persona tiene", "personas tienen")} este puesto${counting}. Cámbialas de puesto o deja de usarlo sin borrarlo.`,
        "IN_USE"
      );
    }
    await logAdminAction({
      actorId: auth.userId,
      action: "JOB_PROFILE_CHANGED",
      summary: `Eliminó el puesto ${profile.name}, que no tenía nadie.`,
      targetType: "JOB_PROFILE",
      targetId: id,
      logger: request.log
    });
    return { ok: true };
  });

  server.get("/job-profiles/:id/people", async (request): Promise<ProfileReadiness[]> => {
    const auth = await authorize(request, "PEOPLE_VIEW");
    const { id } = parse(idParams, request.params);
    const profile = await getPrisma().jobProfile.findUnique({ where: { id }, select: profileSelect });
    if (!profile) {
      throw notFound(NOT_FOUND);
    }
    // Un curso sin publicar todavía no lo puede tomar nadie.
    const courses = profile.courses.map(({ course }) => course).filter((course) => course.status === "PUBLISHED");
    return profileReadiness(auth, { id, level: profile.level, courses }, new Date());
  });

  /** Lo que hay que saber antes de pedirle un curso más a un puesto. */
  server.get("/job-profiles/:id/reach", async (request): Promise<AssignReach> => {
    await authorize(request, "CLIENTS_MANAGE");
    const { id } = parse(idParams, request.params);
    const { courseIds } = parse(reachQuery, request.query);
    const [people, courses] = await Promise.all([
      getPrisma().user.findMany({ where: { jobProfileId: id, ...activeCollaborators }, select: { id: true } }),
      getPrisma().course.findMany({ where: { id: { in: courseIds }, status: "PUBLISHED" }, select: { id: true } })
    ]);
    const ids = (items: Array<{ id: string }>) => items.map((item) => item.id);
    return { people: people.length, receive: await countReceivers(ids(people), ids(courses), new Date()) };
  });
}
