/** Alta y cambios de una persona: sus datos, su puesto, su servicio y los cursos que por eso le tocan. */
import type { Prisma, Role, UserStatus } from "@prisma/client";
import type { MovePreview } from "../contract.js";
import { createLinks, expireLinks, LINK_LIFETIME, type NewLink } from "./access-links.js";
import { syncPeople } from "./assignments.js";
import { isAdmin, type AuthContext } from "./auth.js";
import { granted, takeTurn } from "./batches.js";
import { changed, type Change } from "./changes.js";
import { badRequest, forbidden } from "./http.js";
import { IDENTITY_FIELDS, assertCanEnter, assertIdentityFree, lockIdentities, type Identity } from "./identity.js";
import { transaction, type Db } from "./notify.js";
import { startingPermissions } from "./people.js";
import { serviceScope } from "./scope.js";
import { listText } from "./text.js";
import { formatShortDate } from "./time.js";
import { courseRef, courseSelect } from "./views.js";

/** Lo que no viene se queda como está. Null lo deja vacío. */
export type PersonData = { [Field in keyof Identity]?: string | null | undefined } & {
  name?: string | undefined;
  bio?: string | null | undefined;
  jobProfileId?: string | null | undefined;
  jobTitle?: string | null | undefined;
  hiredAt?: Date | null | undefined;
};
/** Servicio donde trabaja y su puesto ahí. */
type Workplace = { serviceId?: string | null | undefined; position?: string | null | undefined };

type Options = { auth: AuthContext; now: Date };

export const LABEL = {
  name: "Nombre",
  employeeCode: "Número de empleado",
  phone: "Celular",
  email: "Correo",
  jobProfile: "Puesto",
  jobTitle: "Cargo",
  hiredAt: "Ingreso",
  service: "Servicio",
  position: "Puesto en el servicio"
};

/** Da de alta a alguien con su servicio, sus cursos y su enlace para entrar. */
export function createPerson(
  input: PersonData & Workplace & { name: string; roles: Role[] },
  { auth, now }: Options
): Promise<{ id: string; link: NewLink; assigned: number }> {
  const identity: Identity = {
    email: input.email ?? null,
    phone: input.phone ?? null,
    employeeCode: input.employeeCode ?? null
  };
  assertCanEnter(identity);
  return transaction(async (tx) => {
    await takeTurn(tx);
    await lockIdentities(tx);
    await assertIdentityFree(tx, identity, { auth });
    const profile = await activeProfile(tx, input.jobProfileId);
    const { id } = await tx.user.create({
      data: {
        ...identity,
        ...startingPermissions(auth, input.roles),
        displayName: input.name,
        jobProfileId: profile?.id ?? null,
        jobTitle: input.jobTitle ?? null,
        hiredAt: input.hiredAt ?? null,
        status: "INVITED",
        createdById: auth.userId,
        roles: { create: input.roles.map((role) => ({ role })) }
      },
      select: { id: true }
    });
    await moveToService(tx, id, input, { auth, now });
    const assigned = granted(await syncPeople(tx, { userIds: [id], actorId: auth.userId, now }));
    const links = await createLinks(tx, {
      userIds: [id],
      purpose: "ACTIVATION",
      lifetime: LINK_LIFETIME.ACTIVATION,
      createdById: auth.userId,
      now
    });
    return { id, link: links.get(id)!, assigned };
  });
}

type Existing = { id: string; status: UserStatus };

/** Corrige sus datos o lo cambia de lugar, y le pone al día los cursos. Regresa qué cambió. */
export function updatePerson(person: Existing, input: PersonData & Workplace, options: Options): Promise<Change[]> {
  return transaction(async (tx) => {
    await takeTurn(tx);
    return applyChanges(tx, person, input, options);
  });
}

async function applyChanges(
  tx: Db,
  person: Existing,
  { serviceId, position, ...data }: PersonData & Workplace,
  options: Options
): Promise<Change[]> {
  const own = await savePerson(tx, person.id, data, options);
  const place = await moveToService(tx, person.id, { serviceId, position }, options);
  // A una cuenta suspendida no se le asigna nada. Se pone al día cuando vuelva.
  if (person.status !== "DISABLED" && (place.length > 0 || own.some((change) => change.label === LABEL.jobProfile))) {
    await syncPeople(tx, { userIds: [person.id], actorId: options.auth.userId, now: options.now });
  }
  return [...own, ...place];
}

/**
 * Qué pasaría con sus cursos con ese cambio. Lo hace completo y lo deshace, para que diga
 * exactamente lo que va a pasar al guardar.
 */
export async function previewMove(
  person: Existing,
  to: Workplace & Pick<PersonData, "jobProfileId">,
  options: Options
): Promise<MovePreview> {
  const undo = new Error("Solo era para ver qué pasaría.");
  let preview: MovePreview = { enter: [], pause: [], keep: [] };
  try {
    await transaction(async (tx) => {
      await takeTurn(tx);
      const before = await openCourses(tx, person.id);
      await applyChanges(tx, person, to, options);
      const after = await openCourses(tx, person.id);
      const has = (list: OpenCourse[], one: OpenCourse) => list.some((item) => item.course.id === one.course.id && item.cycle === one.cycle);
      const refs = (list: OpenCourse[]) => list.map((item) => courseRef(item.course));
      preview = {
        enter: refs(after.filter((item) => !has(before, item))),
        pause: refs(before.filter((item) => !after.some((other) => other.course.id === item.course.id))),
        keep: refs(after.filter((item) => has(before, item)))
      };
      throw undo;
    });
  } catch (error) {
    if (error !== undo) {
      throw error;
    }
  }
  return preview;
}

const openCourses = (tx: Db, userId: string) =>
  tx.enrollment.findMany({
    where: { userId, status: { not: "SUSPENDED" } },
    orderBy: { course: { title: "asc" } },
    select: { cycle: true, course: { select: courseSelect } }
  });
type OpenCourse = Awaited<ReturnType<typeof openCourses>>[number];

/** Guarda solo sus datos y regresa qué cambió. */
export async function savePerson(tx: Db, id: string, data: PersonData, { auth, now }: Options): Promise<Change[]> {
  await lockIdentities(tx);
  const before = await tx.user.findUniqueOrThrow({
    where: { id },
    select: {
      displayName: true,
      email: true,
      phone: true,
      employeeCode: true,
      bio: true,
      jobTitle: true,
      hiredAt: true,
      jobProfile: { select: { id: true, name: true } }
    }
  });

  const identity: Identity = {
    email: data.email === undefined ? before.email : data.email,
    phone: data.phone === undefined ? before.phone : data.phone,
    employeeCode: data.employeeCode === undefined ? before.employeeCode : data.employeeCode
  };
  const touched = IDENTITY_FIELDS.filter((field) => identity[field] !== before[field]);
  if (touched.length > 0) {
    assertCanEnter(identity);
    const only = (field: keyof Identity) => (touched.includes(field) ? identity[field] : null);
    await assertIdentityFree(
      tx,
      { email: only("email"), phone: only("phone"), employeeCode: only("employeeCode") },
      { exceptId: id, auth }
    );
  }
  const profile =
    data.jobProfileId === undefined || data.jobProfileId === before.jobProfile?.id
      ? before.jobProfile
      : await activeProfile(tx, data.jobProfileId);
  const next = {
    displayName: data.name ?? before.displayName,
    ...identity,
    bio: data.bio === undefined ? before.bio : data.bio,
    jobTitle: data.jobTitle === undefined ? before.jobTitle : data.jobTitle,
    hiredAt: data.hiredAt === undefined ? before.hiredAt : data.hiredAt
  };
  await tx.user.update({ where: { id }, data: { ...next, jobProfileId: profile?.id ?? null } });
  if (touched.includes("email") || touched.includes("phone")) {
    // Un enlace que salió al correo o al celular equivocado ya no puede abrir la cuenta.
    await expireLinks(tx, [id], now);
  }
  return personChanges(before, { ...next, jobProfile: profile });
}

type Described = Identity & {
  displayName: string;
  jobTitle: string | null;
  hiredAt: Date | null;
  jobProfile: { name: string } | null;
};
const dayText = (date: Date | null) => date && formatShortDate(date);

export function personChanges(before: Described, after: Described): Change[] {
  return changed([
    { label: LABEL.name, before: before.displayName, after: after.displayName },
    { label: LABEL.employeeCode, before: before.employeeCode, after: after.employeeCode },
    { label: LABEL.phone, before: before.phone, after: after.phone },
    { label: LABEL.email, before: before.email, after: after.email },
    { label: LABEL.jobProfile, before: before.jobProfile?.name ?? null, after: after.jobProfile?.name ?? null },
    { label: LABEL.jobTitle, before: before.jobTitle, after: after.jobTitle },
    { label: LABEL.hiredAt, before: dayText(before.hiredAt), after: dayText(after.hiredAt) }
  ]);
}

/** El puesto que se escogió, si todavía se usa. */
async function activeProfile(tx: Db, id: string | null | undefined): Promise<{ id: string; name: string } | null> {
  if (!id) {
    return null;
  }
  const profile = await tx.jobProfile.findFirst({ where: { id, active: true }, select: { id: true, name: true } });
  if (!profile) {
    const message = "Ese puesto ya no se usa. Elige otro.";
    throw badRequest(message, { jobProfileId: message });
  }
  return profile;
}

// ---------------------------------------------------------------------------
// Servicio
// ---------------------------------------------------------------------------

/** Dónde trabaja hoy, lo más reciente primero, y si quien pide es responsable de ese servicio. */
export const openAssignments = (auth: AuthContext) =>
  ({
    where: { endedAt: null, service: { status: "ACTIVE" } },
    orderBy: { startedAt: "desc" },
    select: {
      id: true,
      position: true,
      service: {
        select: {
          id: true,
          name: true,
          client: { select: { name: true } },
          managers: { where: { userId: auth.userId }, select: { id: true } }
        }
      }
    }
  }) satisfies Prisma.User$serviceAssignmentsArgs;
type OpenAssignment = Prisma.ServiceAssignmentGetPayload<ReturnType<typeof openAssignments>>;
type Destination = { id: string; name: string; client: { name: string } | null };

/** Dos clientes pueden tener un servicio con el mismo nombre. */
export const serviceText = (service: Omit<Destination, "id">) =>
  service.client ? `${service.name} (${service.client.name})` : service.name;

/**
 * Qué se cierra y qué se abre para que alguien quede en ese servicio. Lo anterior se cierra
 * con su fecha, para que los reportes de ese periodo lo sigan contando. Sin `service` se
 * queda donde está, y con null sale de todos.
 */
export function planMove(
  auth: AuthContext,
  open: OpenAssignment[],
  to: { service?: Destination | null | undefined; position?: string | null | undefined }
) {
  const current = open.slice(0, 1);
  const target = to.service === undefined ? (current[0]?.service ?? null) : to.service;
  const kept = open.find((item) => item.service.id === target?.id) ?? null;
  const position = target && to.position !== undefined ? to.position : (kept?.position ?? null);
  const closed = target === null ? open : current.filter((item) => item !== kept);
  const repositioned = kept && kept.position !== position ? kept : null;
  if (!isAdmin(auth) && [...closed, ...(repositioned ? [repositioned] : [])].some((item) => item.service.managers.length === 0)) {
    throw forbidden("Solo puedes mover a la gente de tus servicios. Pídele el cambio a la administración.");
  }
  const before = target === null ? open : current;
  return {
    closed,
    repositioned,
    joined: kept ? null : target,
    position,
    changes: changed([
      {
        label: LABEL.service,
        before: before.length > 0 ? listText(before.map((item) => serviceText(item.service))) : null,
        after: target && serviceText(target)
      },
      { label: LABEL.position, before: current[0]?.position ?? null, after: position }
    ])
  };
}

async function moveToService(tx: Db, userId: string, to: Workplace, { auth, now }: Options): Promise<Change[]> {
  const { where, ...rest } = openAssignments(auth);
  const open = await tx.serviceAssignment.findMany({ where: { ...where, userId }, ...rest });
  const service =
    typeof to.serviceId === "string"
      ? (open.find((item) => item.service.id === to.serviceId)?.service ?? (await availableService(tx, auth, to.serviceId)))
      : to.serviceId;
  const move = planMove(auth, open, { service, position: to.position });
  await tx.serviceAssignment.updateMany({ where: { id: { in: move.closed.map((item) => item.id) } }, data: { endedAt: now } });
  if (move.repositioned) {
    await tx.serviceAssignment.update({ where: { id: move.repositioned.id }, data: { position: move.position } });
  }
  if (move.joined) {
    await tx.serviceAssignment.create({
      data: { userId, serviceId: move.joined.id, position: move.position, startedAt: now, assignedById: auth.userId }
    });
    // El servicio que traía escrito a mano ya no dice nada: ahora tiene uno de verdad.
    await tx.user.update({ where: { id: userId }, data: { serviceLabel: null } });
  }
  return move.changes;
}

/** El servicio que se escogió, si sigue activo y le toca a quien pide. */
async function availableService(tx: Db, auth: AuthContext, id: string): Promise<Destination> {
  const service = await tx.service.findFirst({
    where: { AND: [{ id, status: "ACTIVE" }, serviceScope(auth)] },
    select: { id: true, name: true, client: { select: { name: true } } }
  });
  if (!service) {
    const message = "Ese servicio no está disponible. Elige otro.";
    throw badRequest(message, { serviceId: message });
  }
  return service;
}
