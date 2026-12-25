/**
 * Las secciones y las clases de un curso: agregarlas, moverlas, cambiarlas y quitarlas. Todo
 * esto corre dentro de `editCourse`, con el curso apartado.
 */
import { randomUUID } from "node:crypto";
import type { LessonKind, Prisma } from "@prisma/client";
import type { AuthContext } from "./auth.js";
import { lessonContentSelect, lessonKind, secondsOf, textMark, type OpenedCourse } from "./course-editor.js";
import { badRequest, conflict, notFound } from "./http.js";
import type { Db } from "./notify.js";
import { LAST_PLACE, numberLessons, sameItems, setOrder } from "./positions.js";
import { assetIdsIn, cleanHtml } from "./rich-text.js";
import { normalizeText } from "./search.js";

/** Largo máximo del título de un curso, una sección, una clase o un examen. */
export const TITLE_MAX = 160;

/** Clave única que conserva el título, para reconocer el registro. */
export const newSlug = (title: string): string =>
  `${normalizeText(title).replace(/[^a-z0-9]+/g, "-").slice(0, 60)}-${randomUUID().slice(0, 8)}`;

// ---------------------------------------------------------------------------
// Secciones
// ---------------------------------------------------------------------------

export async function addModule(tx: Db, courseId: string, title: string): Promise<string> {
  const last = await tx.courseModule.findFirst({
    where: { courseId },
    orderBy: { position: "desc" },
    select: { id: true, title: true, position: true, _count: { select: { lessons: true } } }
  });
  // Un doble toque manda lo mismo dos veces.
  if (last?.title === title && last._count.lessons === 0) {
    return last.id;
  }
  const created = await tx.courseModule.create({
    data: { courseId, title, position: (last?.position ?? 0) + 1 },
    select: { id: true }
  });
  return created.id;
}

/** Quita una sección. Sus clases pasan a la anterior o, si era la primera, a la siguiente. */
export async function removeModule(tx: Db, courseId: string, moduleId: string): Promise<void> {
  const modules = await tx.courseModule.findMany({ where: { courseId }, orderBy: { position: "asc" }, select: { id: true } });
  const ids = modules.map((module) => module.id);
  const index = ids.indexOf(moduleId);
  if (index < 0) {
    throw notFound("Esa sección ya no existe.");
  }
  const heir = ids[index - 1] ?? ids[index + 1];
  if (!heir) {
    throw conflict("Es la única sección del curso. Agrega otra antes de borrar esta.", "LAST_MODULE");
  }
  // Con numeración corrida, las clases conservan su lugar al cambiar de sección.
  await numberLessons(tx, courseId);
  await tx.lesson.updateMany({ where: { moduleId }, data: { moduleId: heir } });
  await tx.quiz.updateMany({ where: { moduleId }, data: { moduleId: heir } });
  await tx.courseModule.delete({ where: { id: moduleId } });
  await setOrder(tx, "CourseModule", ids.filter((id) => id !== moduleId));
}

/** Acomoda todo el curso como lo mandaron. También sirve para cambiar una clase de sección. */
export async function saveOrder(tx: Db, courseId: string, modules: Array<{ id: string; lessonIds: string[] }>): Promise<void> {
  const current = await tx.course.findUniqueOrThrow({
    where: { id: courseId },
    select: { modules: { select: { id: true } }, lessons: { select: { id: true } } }
  });
  const idsOf = (items: Array<{ id: string }>) => items.map((item) => item.id);
  const moduleIds = idsOf(modules);
  const lessonIds = modules.flatMap((module) => module.lessonIds);
  if (!sameItems(idsOf(current.modules), moduleIds) || !sameItems(idsOf(current.lessons), lessonIds)) {
    throw conflict("Alguien cambió el curso mientras lo ordenabas. Vuelve a acomodarlo con lo que hay ahora.", "OUTDATED");
  }
  await setOrder(tx, "CourseModule", moduleIds);
  const homes = modules.flatMap((module) => module.lessonIds.map(() => module.id));
  await tx.$executeRaw`
    UPDATE "Lesson" AS lesson SET "moduleId" = wanted.home, position = wanted.place
    FROM unnest(${lessonIds}::text[], ${homes}::text[]) WITH ORDINALITY AS wanted(id, home, place)
    WHERE lesson.id = wanted.id`;
}

// ---------------------------------------------------------------------------
// Clases
// ---------------------------------------------------------------------------

export type LessonChanges = {
  title?: string;
  moduleId?: string;
  body?: string | null;
  videoUrl?: string | null;
  videoAssetId?: string | null;
  minutes?: number | null;
  textMark?: string;
};

/** La sección que pidieron o, si no dijeron, la última. */
async function sectionFor(tx: Db, courseId: string, moduleId: string | undefined): Promise<string> {
  if (moduleId) {
    const found = await tx.courseModule.findFirst({ where: { id: moduleId, courseId }, select: { id: true } });
    if (!found) {
      throw notFound("Esa sección ya no existe.");
    }
    return found.id;
  }
  const last = await tx.courseModule.findFirst({ where: { courseId }, orderBy: { position: "desc" }, select: { id: true } });
  return last?.id ?? addModule(tx, courseId, "Contenido");
}

/**
 * Liga al curso un archivo ya subido. Tiene que ser de este curso o haberlo subido quien lo
 * usa: si bastara el identificador, cualquiera podría abrir desde su curso un archivo ajeno.
 */
export async function claimAsset(
  tx: Db,
  auth: AuthContext,
  input: { courseId: string; assetId: string; type: "video" | "image"; field: string }
): Promise<void> {
  const { courseId, assetId, type } = input;
  const asset = await tx.asset.findFirst({
    where: {
      id: assetId,
      mimeType: { startsWith: `${type}/` },
      OR: [
        { uploadedById: auth.userId },
        { courseId },
        // Lo comparte con el curso del que se duplicó.
        { videoForLessons: { some: { courseId } } },
        { questionImages: { some: { quiz: { courseId } } } }
      ]
    },
    select: { courseId: true }
  });
  if (!asset) {
    const message = `No encontramos ${type === "video" ? "ese video" : "esa imagen"}. Vuelve a subir el archivo.`;
    throw badRequest(message, { [input.field]: message });
  }
  await tx.asset.update({
    where: { id: assetId },
    // Un video deja de ser documento de una clase: si se cambia por otro, se puede borrar.
    data: { courseId: asset.courseId ?? courseId, ...(type === "video" ? { lessonId: null } : {}) }
  });
}

/** El archivo subido manda sobre el enlace. Poner uno quita el otro. */
async function videoData(tx: Db, auth: AuthContext, courseId: string, changes: LessonChanges) {
  const { videoUrl, videoAssetId } = changes;
  const noLink = { videoUrl: null, videoEmbed: null, videoProvider: null };
  if (videoAssetId) {
    await claimAsset(tx, auth, { courseId, assetId: videoAssetId, type: "video", field: "videoAssetId" });
    return { ...noLink, videoAssetId };
  }
  if (videoUrl) {
    return { ...noLink, videoAssetId: null, videoUrl };
  }
  return { ...(videoUrl === null ? noLink : {}), ...(videoAssetId === null ? { videoAssetId } : {}) };
}

/** Solo lo que vino. */
async function lessonData(tx: Db, auth: AuthContext, courseId: string, changes: LessonChanges) {
  const { title, body, minutes } = changes;
  return {
    ...(title === undefined ? {} : { title }),
    ...(body === undefined ? {} : { body: cleanHtml(body) }),
    ...(minutes === undefined ? {} : { durationSec: secondsOf(minutes) }),
    ...(await videoData(tx, auth, courseId, changes))
  } satisfies Prisma.LessonUncheckedUpdateInput;
}

/** Agrega una clase al final de su sección. */
export async function addLesson(
  tx: Db,
  auth: AuthContext,
  input: { courseId: string; lesson: LessonChanges & { title: string } }
): Promise<string> {
  const { courseId, lesson } = input;
  const moduleId = await sectionFor(tx, courseId, lesson.moduleId);
  const blank = { body: null, videoUrl: null, videoAssetId: null, durationSec: null };
  const content = { ...blank, ...(await lessonData(tx, auth, courseId, lesson)), title: lesson.title };
  const last = await tx.lesson.findFirst({
    where: { moduleId },
    orderBy: [{ position: "desc" }, { id: "desc" }],
    select: { id: true }
  });
  // Un doble toque manda lo mismo dos veces.
  if (last && (await tx.lesson.count({ where: { ...content, id: last.id } })) > 0) {
    return last.id;
  }
  const created = await tx.lesson.create({
    data: { ...content, courseId, moduleId, slug: newSlug(lesson.title), position: LAST_PLACE },
    select: { id: true }
  });
  await numberLessons(tx, courseId);
  await syncLessonKinds(tx, courseId);
  return created.id;
}

/** Cambia una clase. Regresa el video que dejó de usar, por si ya nadie lo necesita. */
export async function changeLesson(
  tx: Db,
  auth: AuthContext,
  input: { courseId: string; lessonId: string; changes: LessonChanges }
): Promise<string | null> {
  const { courseId, lessonId, changes } = input;
  const before = await tx.lesson.findUnique({ where: { id: lessonId }, select: { moduleId: true, videoAssetId: true, body: true } });
  if (!before) {
    throw notFound("Esa clase ya no existe.");
  }
  // Abierta en dos ventanas, la segunda borraría lo que se escribió en la primera.
  if (changes.body !== undefined && changes.textMark && changes.textMark !== textMark(before.body) && cleanHtml(changes.body) !== before.body) {
    throw conflict("El texto de esta clase cambió en otra ventana. Escoge con cuál te quedas.", "OUTDATED");
  }
  const moduleId = changes.moduleId && (await sectionFor(tx, courseId, changes.moduleId));
  const after = await tx.lesson.update({
    where: { id: lessonId },
    data: {
      ...(await lessonData(tx, auth, courseId, changes)),
      // Al cambiar de sección queda al final de la nueva.
      ...(moduleId && moduleId !== before.moduleId ? { moduleId, position: LAST_PLACE } : {})
    },
    select: { videoAssetId: true }
  });
  await numberLessons(tx, courseId);
  await syncLessonKinds(tx, courseId);
  return after.videoAssetId === before.videoAssetId ? null : before.videoAssetId;
}

/** Quita una clase. Regresa los archivos que usaba, por si ya nadie los necesita. */
export async function removeLesson(tx: Db, course: OpenedCourse, lessonId: string): Promise<string[]> {
  const lesson = await tx.lesson.findUnique({
    where: { id: lessonId },
    select: { body: true, videoAssetId: true, assets: { select: { id: true } } }
  });
  if (!lesson) {
    throw notFound("Esa clase ya no existe.");
  }
  if (course.status === "PUBLISHED" && (await tx.lesson.count({ where: { courseId: course.id } })) === 1) {
    throw conflict("Es la única clase de un curso publicado. Agrega otra antes de borrar esta, o retira el curso.", "LAST_LESSON");
  }
  await tx.lesson.delete({ where: { id: lessonId } });
  await numberLessons(tx, course.id);
  return [...lesson.assets.map((asset) => asset.id), ...(lesson.videoAssetId ? [lesson.videoAssetId] : []), ...assetIdsIn(lesson.body)];
}

const KINDS: LessonKind[] = ["TEXT", "VIDEO", "RESOURCE", "MIXED"];

/**
 * Anota qué trae cada clase, para el icono que ve el colaborador. Los documentos se suben
 * aparte, ya con la clase guardada, así que se revisa el curso completo.
 */
export async function syncLessonKinds(tx: Db, courseId: string): Promise<void> {
  const lessons = await tx.lesson.findMany({ where: { courseId }, select: { id: true, kind: true, ...lessonContentSelect } });
  for (const kind of KINDS) {
    const ids = lessons.filter((lesson) => lesson.kind !== kind && lessonKind(lesson) === kind).map((lesson) => lesson.id);
    if (ids.length > 0) {
      await tx.lesson.updateMany({ where: { id: { in: ids } }, data: { kind } });
    }
  }
}
