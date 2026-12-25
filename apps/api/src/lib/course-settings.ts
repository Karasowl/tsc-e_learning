/**
 * Los datos de un curso: a quién le toca, qué constancia da, quién lo imparte y qué otros
 * cursos hay que acreditar antes.
 */
import type { CourseAudience } from "@prisma/client";
import type { CourseInput } from "../contract.js";
import { syncCourse } from "./assignments.js";
import { can, isAdmin, type AuthContext } from "./auth.js";
import { granted, takeTurn } from "./batches.js";
import { editCourse, secondsOf, type OpenedCourse } from "./course-editor.js";
import { logCourse } from "./course-life.js";
import { badRequest, conflict, forbidden } from "./http.js";
import { transaction, type Db } from "./notify.js";
import { cleanHtml } from "./rich-text.js";
import { assertCanGiveAll, courseScope } from "./scope.js";
import { listText, plural } from "./text.js";

const AUDIENCE_TEXT: Record<CourseAudience, string> = {
  SELECTED: "a quien se le asigne",
  EVERYONE: "a todos los colaboradores",
  SERVICE: "a la gente de sus servicios"
};

/** Lo que vino del formulario, con la fecha ya leída. Solo se toca lo que trae. */
export type CourseChanges = Omit<CourseInput, "approvedAt"> & { approvedAt?: Date | null | undefined };

export async function updateCourse(auth: AuthContext, courseId: string, changes: CourseChanges): Promise<void> {
  const { minutes, objectives, description, approvedAt, certificateTemplateId, signatoryIds, teacherId, ...same } = changes;
  const { course, audience, newTeacher, newSigners } = await editCourse(auth, courseId, async (tx, course) => {
    const { audience, surveyMode } = await tx.course.findUniqueOrThrow({ where: { id: courseId }, select: { audience: true, surveyMode: true } });
    const changesSurvey = same.surveyMode !== undefined && same.surveyMode !== surveyMode;
    if (changesSurvey && course.teacherId === auth.userId && !can(auth, "INSTRUCTORS_MANAGE")) {
      throw forbidden("Cuándo se evalúa a quien imparte lo decide otra persona. Pídeselo a la administración.");
    }
    if (same.audience === "EVERYONE" && audience !== "EVERYONE") {
      assertCanGiveAll(auth);
    }
    await tx.course.update({
      where: { id: courseId },
      data: {
        ...same,
        ...(minutes === undefined ? {} : { durationSec: secondsOf(minutes) }),
        ...(objectives === undefined ? {} : { objectives: objectives.join("\n") || null }),
        ...(description === undefined ? {} : { description: cleanHtml(description) }),
        ...(approvedAt === undefined ? {} : { approvedAt })
      }
    });
    if (certificateTemplateId !== undefined) {
      await chooseTemplate(tx, courseId, certificateTemplateId);
    }
    return {
      course,
      audience,
      newTeacher: teacherId === undefined ? null : await changeTeacher(tx, auth, course, teacherId),
      newSigners: signatoryIds === undefined ? null : await chooseSignatories(tx, auth, course, signatoryIds)
    };
  });

  if (newTeacher) {
    await logCourse(auth, courseId, "COURSE_UPDATED", newTeacher);
  }
  if (newSigners) {
    await logCourse(auth, courseId, "COURSE_UPDATED", newSigners);
  }
  if (same.audience !== undefined && same.audience !== audience) {
    // Va aparte: el turno para asignar se toma antes de apartar el curso, nunca al revés.
    const people = await transaction(async (tx) => {
      await takeTurn(tx);
      return granted(await syncCourse(tx, { courseId, actorId: auth.userId, now: new Date() }));
    });
    const assigned = people > 0 ? ` Se asignó a ${plural(people, "colaborador", "colaboradores")}.` : "";
    await logCourse(
      auth,
      courseId,
      "COURSE_UPDATED",
      `Cambió a quién le toca "${course.title}": antes ${AUDIENCE_TEXT[audience]}, ahora ${AUDIENCE_TEXT[same.audience]}.${assigned}`
    );
  }
}

/** Regresa qué anotar, o null si lo imparte la misma persona. */
async function changeTeacher(tx: Db, auth: AuthContext, course: OpenedCourse, teacherId: string | null): Promise<string | null> {
  if (teacherId === course.teacherId) {
    return null;
  }
  if (!isAdmin(auth) || !can(auth, "COURSES_ALL")) {
    throw forbidden("No puedes cambiar quién imparte el curso. Pídeselo a la administración.");
  }
  const people = await tx.user.findMany({
    where: { id: { in: [teacherId, course.teacherId].flatMap((id) => id ?? []) } },
    select: { id: true, displayName: true, status: true, roles: { select: { role: true } } }
  });
  const next = people.find((person) => person.id === teacherId);
  if (teacherId && (!next || next.status === "DISABLED" || next.roles.every(({ role }) => role === "STUDENT"))) {
    const message = "Elige a alguien del personal que tenga su cuenta activa.";
    throw badRequest(message, { teacherId: message });
  }
  await tx.course.update({ where: { id: course.id }, data: { teacherId } });
  const before = people.find((person) => person.id === course.teacherId);
  return `Cambió quién imparte "${course.title}": antes ${before?.displayName ?? "nadie"}, ahora ${next?.displayName ?? "nadie"}.`;
}

/** Sin plantilla propia, la constancia sale con la de la casa. */
async function chooseTemplate(tx: Db, courseId: string, templateId: string | null): Promise<void> {
  if (templateId && (await tx.certificateTemplate.count({ where: { id: templateId } })) === 0) {
    const message = "Esa plantilla ya no existe. Elige otra.";
    throw badRequest(message, { certificateTemplateId: message });
  }
  await tx.certificateTemplateCourse.deleteMany({ where: { courseId, templateId: { not: templateId ?? "" } } });
  if (templateId) {
    await tx.certificateTemplateCourse.createMany({ data: [{ courseId, templateId }], skipDuplicates: true });
  }
}

/** Quién firma en lugar de los de siempre. Regresa qué anotar, o null si quedan los mismos. */
async function chooseSignatories(tx: Db, auth: AuthContext, course: OpenedCourse, wanted: string[]): Promise<string | null> {
  const before = await tx.courseSignatory.findMany({
    where: { courseId: course.id },
    orderBy: { position: "asc" },
    select: { signatoryId: true }
  });
  if (before.map((link) => link.signatoryId).join() === wanted.join()) {
    return null;
  }
  if (!can(auth, "CERTIFICATES_DESIGN")) {
    throw forbidden("No puedes cambiar quién firma la constancia. Pídeselo a la administración.");
  }
  const found = await tx.signatory.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } });
  if (found.length < wanted.length) {
    const message = "Uno de los firmantes ya no está. Actualiza la lista y escoge otra vez.";
    throw badRequest(message, { signatoryIds: message });
  }
  await tx.courseSignatory.deleteMany({ where: { courseId: course.id } });
  await tx.courseSignatory.createMany({ data: wanted.map((signatoryId, position) => ({ courseId: course.id, signatoryId, position })) });
  const names = wanted.map((id) => found.find((row) => row.id === id)!.name);
  return `Cambió quién firma la constancia de "${course.title}": ahora ${names.length > 0 ? listText(names, 3) : "los de siempre"}.`;
}

/** Cursos que hay que acreditar antes de empezar este. La lista llega completa. */
export async function savePrerequisites(auth: AuthContext, courseId: string, wanted: string[]): Promise<void> {
  await editCourse(auth, courseId, async (tx) => {
    // Dos cursos que se piden uno al otro en el mismo instante no se verían entre sí.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('cursos que van antes', 0))`;
    const [links, allowed] = await Promise.all([
      tx.coursePrerequisite.findMany({ select: { courseId: true, requiresId: true } }),
      tx.course.findMany({
        where: {
          id: { in: wanted, not: courseId },
          OR: [
            // Los que ya tenía se quedan, aunque hoy no los pudiera escoger.
            { requiredByCourses: { some: { courseId } } },
            { status: "PUBLISHED" },
            { AND: [{ status: { not: "ARCHIVED" } }, courseScope(auth)] }
          ]
        },
        select: { id: true, title: true }
      })
    ]);
    if (allowed.length < wanted.length) {
      const message = wanted.includes(courseId)
        ? "Un curso no puede pedirse a sí mismo."
        : "Uno de los cursos que elegiste ya no está disponible. Quítalo y elige otro.";
      throw badRequest(message, { courseIds: message });
    }

    const before = new Map<string, string[]>();
    for (const link of links) {
      before.set(link.courseId, [...(before.get(link.courseId) ?? []), link.requiresId]);
    }
    const circular = allowed.find((course) => leadsTo(course.id, courseId, before));
    if (circular) {
      throw conflict(`"${circular.title}" ya pide este curso antes, y nadie podría empezar ninguno de los dos.`, "CYCLE");
    }
    await tx.coursePrerequisite.deleteMany({ where: { courseId, requiresId: { notIn: wanted } } });
    await tx.coursePrerequisite.createMany({
      data: wanted.map((requiresId) => ({ courseId, requiresId })),
      skipDuplicates: true
    });
  });
}

/** Siguiendo lo que cada curso pide antes, ¿se llega de uno al otro? */
function leadsTo(from: string, target: string, before: Map<string, string[]>): boolean {
  const seen = new Set<string>();
  const pending = [from];
  while (pending.length > 0) {
    const current = pending.pop()!;
    if (current === target) {
      return true;
    }
    if (!seen.has(current)) {
      seen.add(current);
      pending.push(...(before.get(current) ?? []));
    }
  }
  return false;
}
