/** Programar una sesión, cambiarla y cancelarla, con su aviso a los citados. */
import { isAdmin, type AuthContext } from "./auth.js";
import { takeTurn } from "./batches.js";
import { activeStaff, findCollaborators } from "./collaborators.js";
import { sessionChanged } from "./events.js";
import { fieldChanges } from "./fields.js";
import { badRequest, conflict, forbidden } from "./http.js";
import { transaction, type Db } from "./notify.js";
import { assertCanGive, serviceScope } from "./scope.js";
import { listText, plural } from "./text.js";
import { formatShortDate, localParts } from "./time.js";
import {
  assertNotCancelled,
  assertNotListed,
  changeSession,
  sessionData,
  sessionName,
  sessionScope,
  type SessionChange,
  type SessionData
} from "./training-sessions.js";

type Fields = Pick<
  SessionData,
  | "title"
  | "courseId"
  | "serviceId"
  | "instructorId"
  | "place"
  | "meetingUrl"
  | "startsAt"
  | "durationMin"
  | "capacity"
  | "topics"
  | "notes"
>;
/** Lo que no viene se queda como estaba. */
export type SessionInput = Pick<Fields, "title" | "startsAt"> & Partial<Fields> & { userIds: string[] };

type Links = Pick<Fields, "serviceId" | "instructorId">;
const NO_LINKS: Links = { serviceId: null, instructorId: null };

/** El curso tiene que seguir en uso, y quien cita tiene que poder dárselo a esa gente. */
async function assertCourse(tx: Db, auth: AuthContext, courseId: string | null, { isNew, userIds }: { isNew: boolean; userIds: string[] }) {
  if (!courseId) {
    return;
  }
  const course = await tx.course.findUnique({ where: { id: courseId }, select: { id: true, teacherId: true, status: true } });
  // Una sesión que ya existía puede ser de un curso que después se archivó.
  if (!course || (isNew && course.status === "ARCHIVED")) {
    throw badRequest("Ese curso ya no está disponible. Elige otro.", { courseId: "Elige otro curso." });
  }
  await assertCanGive(tx, auth, [course], userIds);
}

/** Revisa solo lo que se cambió: una sesión vieja puede ser de un servicio ya archivado. */
async function assertLinks(tx: Db, auth: AuthContext, before: Links, after: Links): Promise<void> {
  const { serviceId, instructorId } = after;
  if (serviceId && serviceId !== before.serviceId) {
    const service = await tx.service.count({ where: { AND: [{ id: serviceId, status: "ACTIVE" }, serviceScope(auth)] } });
    if (service === 0) {
      throw badRequest("Ese servicio ya no está disponible. Elige otro.", { serviceId: "Elige otro servicio." });
    }
  }
  if (instructorId && instructorId !== before.instructorId) {
    const instructor = await tx.user.count({ where: { id: instructorId, ...activeStaff } });
    if (instructor === 0) {
      const message = "Quien imparte tiene que ser instructor o administrador con la cuenta activa. Elige a otra persona.";
      throw badRequest(message, { instructorId: message });
    }
  }
}

function assertFits(capacity: number | null, people: number): void {
  if (capacity !== null && people > capacity) {
    const extra = plural(people - capacity, "persona", "personas");
    throw conflict(`El cupo es de ${capacity} y la lista tiene ${people}. Quita a ${extra} o sube el cupo.`, "OVER_CAPACITY");
  }
}

/** Nadie programa algo que después no podría ni abrir. */
async function assertStillMine(tx: Db, auth: AuthContext, id: string): Promise<void> {
  if ((await tx.trainingSession.count({ where: { AND: [{ id }, sessionScope(auth)] } })) === 0) {
    throw forbidden("Así la capacitación ya no te tocaría. Quédate como instructor o elige uno de tus servicios.");
  }
}

/** Los citados: quienes la toman y quien la imparte. A quien hace el cambio no se le avisa. */
function summoned(auth: AuthContext, session: Pick<SessionData, "instructorId" | "attendances">): string[] {
  const people = session.attendances.map((item) => item.userId);
  return [...new Set([...people, ...(session.instructorId ? [session.instructorId] : [])])].filter((id) => id !== auth.userId);
}

/** Lo que ya pasó no se avisa. */
async function tell(tx: Db, change: "SCHEDULED" | "MOVED" | "CANCELLED", userIds: string[], session: SessionData, now: Date) {
  const { title, startsAt, place, meetingUrl } = session;
  if (startsAt > now) {
    await sessionChanged(tx, { change, userIds, title, startsAt, place: place ?? (meetingUrl ? "línea" : null), now });
  }
}

const FIELDS = [
  ["title", "Nombre"],
  ["startsAt", "Fecha"],
  ["place", "Lugar"],
  ["meetingUrl", "Enlace"],
  ["course", "Curso"],
  ["service", "Servicio"],
  ["instructor", "Imparte"],
  ["durationMin", "Duración"],
  ["capacity", "Cupo"],
  ["topics", "Temas"],
  ["notes", "Notas"]
] as const;

/** "23 dic 2026 a las 9:30" */
function moment(date: Date): string {
  const { hour, minute } = localParts(date);
  return `${formatShortDate(date)} a las ${hour}:${String(minute).padStart(2, "0")}`;
}

const values = (session: SessionData) => ({
  title: session.title,
  startsAt: moment(session.startsAt),
  place: session.place,
  meetingUrl: session.meetingUrl,
  course: session.course?.title ?? null,
  service: session.service?.name ?? null,
  instructor: session.instructor?.displayName ?? null,
  durationMin: session.durationMin === null ? null : plural(session.durationMin, "minuto", "minutos"),
  capacity: session.capacity === null ? null : String(session.capacity),
  topics: session.topics.length > 0 ? listText(session.topics) : null,
  notes: session.notes
});

/** Dos toques seguidos dejan una sola sesión: el segundo recibe la que ya se guardó. */
export async function createSession(
  auth: AuthContext,
  { userIds, ...input }: SessionInput,
  now: Date
): Promise<{ id: string; change: SessionChange }> {
  const people = await findCollaborators(userIds);
  // Un instructor que no dice quién la imparte se refiere a sí mismo.
  const links = { ...NO_LINKS, ...input, instructorId: input.instructorId ?? (isAdmin(auth) ? null : auth.userId) };
  const { serviceId, instructorId } = links;
  const courseId = input.courseId ?? null;
  return transaction(async (tx) => {
    await takeTurn(tx);
    await assertCourse(tx, auth, courseId, { isNew: true, userIds: people.map((person) => person.id) });
    await assertLinks(tx, auth, NO_LINKS, links);
    assertNotListed(instructorId, people);
    assertFits(input.capacity ?? null, people.length);

    const twin = await tx.trainingSession.findFirst({
      where: { title: input.title, startsAt: input.startsAt, courseId, serviceId, instructorId, status: { not: "CANCELLED" } },
      select: { id: true, attendances: { select: { userId: true } } }
    });
    if (twin) {
      const listed = new Set(twin.attendances.map((item) => item.userId));
      if (listed.size === people.length && people.every((person) => listed.has(person.id))) {
        return { id: twin.id, change: null };
      }
      throw conflict("Ya hay una capacitación igual a esa hora. Ábrela y cambia ahí la lista.", "DUPLICATE");
    }

    const session = await tx.trainingSession.create({
      data: {
        ...input,
        instructorId,
        createdById: auth.userId,
        attendances: { createMany: { data: people.map((person) => ({ userId: person.id })) } }
      },
      select: sessionData
    });
    await assertStillMine(tx, auth, session.id);
    await tell(tx, "SCHEDULED", summoned(auth, session), session, now);
    const count = plural(people.length, "persona", "personas");
    const verb = session.startsAt > now ? "Programó" : "Registró";
    return {
      id: session.id,
      change: {
        summary: `${verb} la capacitación ${session.title} del ${moment(session.startsAt)}, con ${count}.`,
        userIds: people.map((person) => person.id)
      }
    };
  });
}

/**
 * La lista de gente reemplaza a la anterior, pero a quien ya se le pasó lista no se le borra. Salvo
 * que resulte que esa persona la dio.
 */
export function updateSession(auth: AuthContext, id: string, { userIds, ...input }: SessionInput, now: Date): Promise<SessionChange> {
  return changeSession(auth, id, async (tx, before) => {
    assertNotCancelled(before);
    if (before.status === "DONE") {
      throw conflict("Esta capacitación ya se cerró. Solo se puede corregir quién asistió.", "SESSION_CLOSED");
    }
    const wanted = new Set(userIds);
    const listed = new Set(before.attendances.map((item) => item.userId));
    const { courseId, ...links } = { ...before, ...input };
    const removed = before.attendances.filter(
      ({ userId, attended }) => !wanted.has(userId) && (attended === null || userId === links.instructorId)
    );
    const added = await findCollaborators(userIds.filter((userId) => !listed.has(userId)), tx);
    const isNew = courseId !== before.courseId;
    const joining = added.map((person) => person.id);
    // Con otro curso se revisa a todos los que se quedan, también a quien ya se le pasó lista.
    const kept = before.attendances.filter((item) => !removed.includes(item));
    const staying = kept.map((item) => item.userId);
    await assertCourse(tx, auth, courseId, { isNew, userIds: isNew ? [...staying, ...joining] : joining });
    await assertLinks(tx, auth, before, links);
    const newTeacher = links.instructorId !== before.instructorId;
    assertNotListed(links.instructorId, [
      ...added,
      ...(newTeacher ? kept.map(({ userId, user }) => ({ id: userId, displayName: user.displayName })) : [])
    ]);
    const capacity = input.capacity === undefined ? before.capacity : input.capacity;
    // Quien llegó de última hora pudo rebasar el cupo. Eso no impide corregir otra cosa.
    if (added.length > 0 || capacity !== before.capacity) {
      assertFits(capacity, listed.size - removed.length + added.length);
    }

    await tx.trainingAttendance.deleteMany({ where: { sessionId: id, userId: { in: removed.map((item) => item.userId) } } });
    await tx.trainingAttendance.createMany({ data: added.map((person) => ({ sessionId: id, userId: person.id })) });
    const after = await tx.trainingSession.update({ where: { id }, data: input, select: sessionData });
    await assertStillMine(tx, auth, id);

    const told = new Set(summoned(auth, before));
    const current = summoned(auth, after);
    await tell(tx, "SCHEDULED", current.filter((userId) => !told.has(userId)), after, now);
    if (after.startsAt.getTime() !== before.startsAt.getTime() || after.place !== before.place || after.meetingUrl !== before.meetingUrl) {
      await tell(tx, "MOVED", current.filter((userId) => told.has(userId)), after, now);
    }

    const summary = [
      ...(added.length > 0 ? [`Citó a ${listText(added.map((person) => person.displayName), 5)}.`] : []),
      ...(removed.length > 0 ? [`Quitó a ${listText(removed.map((item) => item.user.displayName), 5)}.`] : []),
      fieldChanges(FIELDS, values(before), values(after))
    ]
      .filter(Boolean)
      .join(" ");
    return summary
      ? { summary: `Cambió ${sessionName(before)}. ${summary}`, userIds: [...new Set([...listed, ...added.map((person) => person.id)])] }
      : null;
  });
}

export function cancelSession(auth: AuthContext, id: string, now: Date): Promise<SessionChange> {
  return changeSession(auth, id, async (tx, session) => {
    if (session.status === "CANCELLED") {
      return null;
    }
    if (session.status === "DONE") {
      throw conflict("Esta capacitación ya se cerró y no se puede cancelar.", "SESSION_CLOSED");
    }
    await tx.trainingSession.update({ where: { id }, data: { status: "CANCELLED" } });
    await tell(tx, "CANCELLED", summoned(auth, session), session, now);
    const userIds = session.attendances.map((item) => item.userId);
    return { summary: `Canceló ${sessionName(session)}, con ${plural(userIds.length, "persona citada", "personas citadas")}.`, userIds };
  });
}
