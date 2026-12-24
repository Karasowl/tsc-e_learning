/** Pasar lista en una sesión y cerrarla. Al cerrarla, a quien asistió le cuenta la capacitación. */
import type { AttendanceInput } from "../contract.js";
import { isAdmin, type AuthContext } from "./auth.js";
import { changed, changesText } from "./changes.js";
import { activeCollaborators, findCollaborators } from "./collaborators.js";
import { giveTraining, trainerFor } from "./give-training.js";
import { conflict } from "./http.js";
import type { Db } from "./notify.js";
import { assertCanGive } from "./scope.js";
import { plural } from "./text.js";
import { endOfLocalDay, formatLongDate, startOfLocalDay } from "./time.js";
import { assertNotCancelled, assertNotListed, changeSession, sessionName, type SessionChange, type SessionData } from "./training-sessions.js";

function assertStarted(session: SessionData, now: Date): void {
  if (startOfLocalDay(session.startsAt) > now) {
    throw conflict(`Esta capacitación es el ${formatLongDate(session.startsAt)}. Ese día podrás pasar lista.`, "SESSION_NOT_STARTED");
  }
}

/**
 * Con curso, lo que se cierra vale como capacitación dada por quien la imparte, y su firma
 * sale en las constancias. Nadie la usa por esa persona, salvo quien administra, que solo captura.
 */
function assertGiver(auth: AuthContext, { course, instructorId, instructor }: SessionData): void {
  if (course && instructorId && instructorId !== auth.userId && !isAdmin(auth)) {
    throw conflict(
      `La imparte ${instructor?.displayName ?? "otra persona"}, y su firma sale en las constancias. Pídele que la cierre, o pide apoyo a un administrador. Si la diste tú, primero ponla a tu nombre.`,
      "OTHER_INSTRUCTOR"
    );
  }
}

/** Quien llega sin estar citado pasa si es del servicio de la sesión, o si de todos modos se le podría dar el curso. */
async function assertCanJoin(tx: Db, auth: AuthContext, { course, serviceId }: SessionData, userIds: string[]): Promise<void> {
  if (!course || userIds.length === 0) {
    return;
  }
  const ofService = serviceId
    ? await tx.serviceAssignment.findMany({ where: { serviceId, endedAt: null, userId: { in: userIds } }, select: { userId: true } })
    : [];
  const known = new Set(ofService.map((item) => item.userId));
  await assertCanGive(tx, auth, [course], userIds.filter((userId) => !known.has(userId)));
}

/** A quien asistió se le asigna el curso si no lo tenía, y consta que ya tomó la capacitación. */
async function giveTo(tx: Db, auth: AuthContext, session: SessionData, userIds: string[], now: Date): Promise<void> {
  const { course, startsAt } = session;
  if (!course || userIds.length === 0) {
    return;
  }
  if (course.status !== "PUBLISHED") {
    throw conflict(
      `${course.title} no está publicado y la capacitación no se puede registrar. Pide que lo publiquen o cámbiale el curso.`,
      "COURSE_NOT_PUBLISHED"
    );
  }
  const trainedById = session.instructorId ?? trainerFor(auth, course);
  // Nadie se capacita a sí mismo: firmaría su propia constancia.
  const active = await tx.user.findMany({ where: { id: { in: userIds, not: trainedById }, ...activeCollaborators }, select: { id: true } });
  await giveTraining(tx, {
    userIds: active.map((person) => person.id),
    courses: [{ id: course.id, trainedById }],
    trainedAt: startsAt > now ? now : startsAt,
    attended: true,
    actorId: auth.userId,
    now
  });
}

/** Se marcó presente a quien no fue: vuelve a esperar la capacitación, salvo que ya haya acreditado. */
async function takeBack(tx: Db, { course, startsAt }: SessionData, userIds: string[]): Promise<void> {
  if (!course || userIds.length === 0) {
    return;
  }
  const enrollments = await tx.enrollment.findMany({
    where: {
      courseId: course.id,
      userId: { in: userIds },
      status: { in: ["ACTIVE", "EXPIRED"] },
      trainedAt: { gte: startOfLocalDay(startsAt), lte: endOfLocalDay(startsAt) }
    },
    select: { id: true, dueDays: true }
  });
  const ids = (items: typeof enrollments) => ({ id: { in: items.map((item) => item.id) } });
  await tx.enrollment.updateMany({ where: ids(enrollments), data: { trainedAt: null, trainedById: null } });
  if (course.requiresSession) {
    // Su plazo corría desde ese día.
    await tx.enrollment.updateMany({
      where: ids(enrollments.filter((item) => item.dueDays !== null)),
      data: { status: "ACTIVE", expiresAt: null }
    });
  }
}

const attendedText = (value: boolean | null) => (value === null ? null : value ? "asistió" : "no asistió");
const practiceText = (value: boolean | null) => (value === null ? null : value ? "bien hecha" : "por mejorar");

/**
 * Guarda la lista. Quien no estaba citado y llegó de última hora se agrega. Con la sesión ya
 * cerrada sirve para corregir: cuenta de inmediato para quien se marque presente.
 */
export function takeAttendance(auth: AuthContext, id: string, marks: AttendanceInput[], now: Date): Promise<SessionChange> {
  return changeSession(auth, id, async (tx, session) => {
    assertNotCancelled(session);
    assertStarted(session, now);
    const closed = session.status === "DONE";
    if (closed) {
      assertGiver(auth, session);
    }
    const before = new Map(session.attendances.map((item) => [item.userId, item]));
    const late = await findCollaborators(marks.map((mark) => mark.userId).filter((userId) => !before.has(userId)), tx);
    assertNotListed(session.instructorId, late);
    await assertCanJoin(tx, auth, session, late.map((person) => person.id));

    const news = [...new Map(marks.map((mark) => [mark.userId, mark])).values()].flatMap((mark) => {
      const old = before.get(mark.userId);
      // Cerrada, quien no está marcado no asistió. Y quien no asistió no hizo la práctica.
      const attended = closed ? mark.attended === true : mark.attended;
      const practiceOk = attended === false ? null : mark.practiceOk;
      const notes = mark.notes === undefined ? (old?.notes ?? null) : mark.notes;
      const same = old && old.attended === attended && old.practiceOk === practiceOk && old.notes === notes;
      return same ? [] : [{ old, data: { sessionId: id, userId: mark.userId, attended, practiceOk, notes } }];
    });
    if (news.length === 0) {
      return null;
    }
    const userIds = news.map((item) => item.data.userId);
    const present = news.filter((item) => item.data.attended && !item.old?.attended).map((item) => item.data.userId);
    await tx.trainingAttendance.deleteMany({ where: { sessionId: id, userId: { in: userIds } } });
    await tx.trainingAttendance.createMany({ data: news.map((item) => item.data) });
    if (closed) {
      const idsOf = (items: typeof news) => items.map((item) => item.data.userId);
      await giveTo(tx, auth, session, present, now);
      await takeBack(tx, session, idsOf(news.filter((item) => !item.data.attended && item.old?.attended)));
    }

    if (news.length === 1) {
      const { old, data } = news[0]!;
      const name = old ? old.user.displayName : late[0]!.displayName;
      const changes = changesText(
        changed([
          { label: "Asistencia", before: attendedText(old?.attended ?? null), after: attendedText(data.attended) },
          { label: "Práctica", before: practiceText(old?.practiceOk ?? null), after: practiceText(data.practiceOk) },
          { label: "Notas", before: old?.notes ?? null, after: data.notes }
        ])
      );
      return { summary: `En ${sessionName(session)}, ${name}. ${changes}`.trim(), userIds };
    }
    const attended = news.filter((item) => item.data.attended).length;
    const verb = closed ? "Corrigió la lista de" : "Pasó lista en";
    return { summary: `${verb} ${sessionName(session)}: ${plural(attended, "asistió", "asistieron")} de ${news.length}.`, userIds };
  });
}

/** Cerrarla otra vez no hace nada nuevo. */
export function closeSession(auth: AuthContext, id: string, now: Date): Promise<SessionChange> {
  return changeSession(auth, id, async (tx, session) => {
    if (session.status === "DONE") {
      return null;
    }
    assertNotCancelled(session);
    assertStarted(session, now);
    assertGiver(auth, session);
    const { attendances } = session;
    if (attendances.every((item) => item.attended === null)) {
      throw conflict("Falta pasar lista. Marca quién asistió y ciérrala otra vez.", "ATTENDANCE_MISSING");
    }
    await tx.trainingAttendance.updateMany({ where: { sessionId: id, attended: null }, data: { attended: false, practiceOk: null } });
    await tx.trainingSession.update({ where: { id }, data: { status: "DONE" } });
    const present = attendances.filter((item) => item.attended).map((item) => item.userId);
    await giveTo(tx, auth, session, present, now);
    return {
      summary: `Cerró ${sessionName(session)}: ${plural(present.length, "asistió", "asistieron")} de ${attendances.length}.`,
      userIds: attendances.map((item) => item.userId)
    };
  });
}
