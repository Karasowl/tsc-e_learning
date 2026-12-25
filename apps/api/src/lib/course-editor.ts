/**
 * El editor de cursos: quién lo abre, quién cambia algo y cómo se entregan un curso y una
 * clase a quien los arma.
 *
 * Todo cambio aparta el curso mientras se guarda (`lockCourse`). Si dos personas lo editan a
 * la vez, la segunda espera y trabaja sobre lo que dejó la primera.
 */
import { createHash } from "node:crypto";
import type { LessonKind, Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { CourseEditor, LessonEditor } from "../contract.js";
import { assetLinkSelect, optionalAssetUrl } from "./asset-urls.js";
import { logAdminAction } from "./audit.js";
import { can, type AuthContext } from "./auth.js";
import { countBy, countsOf } from "./compliance.js";
import { courseChecklists } from "./course-check.js";
import { LESSON_ORDER } from "./course-lessons.js";
import { finishRecalculation, withRecalculation } from "./course-recalc.js";
import { notFound } from "./http.js";
import { transaction, type Db } from "./notify.js";
import { renderHtml } from "./rich-text.js";
import { normalizePassingPercent } from "./rules-snapshot.js";
import { assertEditable, canEditCourse, canSeeCourseResults, courseScope } from "./scope.js";
import { startOfLocalDay } from "./time.js";
import { lessonVideo, parseVideo } from "./video.js";
import {
  courseRef,
  courseSelect,
  fileLink,
  fileLinkOrNull,
  fileSelect,
  iso,
  isoOrNull,
  numberOrNull,
  personRefOrNull,
  personSelect,
  serviceRef,
  serviceSelect
} from "./views.js";

// ---------------------------------------------------------------------------
// Abrir y cambiar
// ---------------------------------------------------------------------------

const openedSelect = {
  ...courseSelect,
  status: true,
  teacherId: true,
  publishedAt: true,
  reviewNote: true,
  updatedAt: true
} satisfies Prisma.CourseSelect;
export type OpenedCourse = Prisma.CourseGetPayload<{ select: typeof openedSelect }>;

/** Curso que puede ver por dentro, aunque no lo pueda cambiar. */
export async function openCourse(auth: AuthContext, courseId: string, client: Db = getPrisma()): Promise<OpenedCourse> {
  const course = await client.course.findUnique({ where: { id: courseId }, select: openedSelect });
  if (!course || !canSeeCourseResults(auth, course)) {
    throw notFound("No encontramos ese curso.");
  }
  return course;
}

/** El curso de una sección, una clase o un examen. Si no lo puede ver, es como si no existiera. */
export async function courseOf(auth: AuthContext, part: Prisma.CourseWhereInput, missing: string): Promise<string> {
  const course = await getPrisma().course.findFirst({ where: { AND: [part, courseScope(auth)] }, select: { id: true } });
  if (!course) {
    throw notFound(missing);
  }
  return course.id;
}

/** Aparta el curso hasta que termine la transacción y comprueba que esta persona lo pueda cambiar. */
export async function lockCourse(tx: Db, auth: AuthContext, courseId: string, now: Date): Promise<OpenedCourse> {
  await tx.course.updateMany({ where: { id: courseId }, data: { updatedAt: now } });
  const course = await openCourse(auth, courseId, tx);
  assertEditable(auth, course);
  return course;
}

/** Un cambio al contenido de un curso. Si con él alguien ya cumplió con todo, queda acreditado. */
export async function editCourse<T>(
  auth: AuthContext,
  courseId: string,
  work: (tx: Db, course: OpenedCourse, now: Date) => Promise<T>
): Promise<T> {
  const { course, result, next } = await transaction(async (tx) => {
    const now = new Date();
    const locked = await lockCourse(tx, auth, courseId, now);
    return { course: locked, ...(await withRecalculation(tx, { courseId, now }, () => work(tx, locked, now))) };
  });
  await noteEdit(auth, course);
  await finishRecalculation(courseId, next);
  return result;
}

/** Deja un solo rastro por curso, persona y día: anotar cada guardado taparía lo importante. */
async function noteEdit(auth: AuthContext, course: OpenedCourse): Promise<void> {
  const noted = await getPrisma().auditEvent.findFirst({
    where: {
      action: "COURSE_UPDATED",
      targetId: course.id,
      actorId: auth.userId,
      createdAt: { gte: startOfLocalDay(new Date()) },
      metadata: { path: ["edits"], equals: true }
    },
    select: { id: true }
  });
  if (!noted) {
    await logAdminAction({
      actorId: auth.userId,
      action: "COURSE_UPDATED",
      summary: `Hizo cambios al contenido de "${course.title}".`,
      targetType: "COURSE",
      targetId: course.id,
      metadata: { edits: true }
    });
  }
}

// ---------------------------------------------------------------------------
// Minutos
// ---------------------------------------------------------------------------

/** Con dos decimales alcanza para regresar al mismo segundo al guardar. Cero es no tener dato. */
export const minutesOf = (seconds: number | null): number | null => (seconds ? Math.round((seconds / 60) * 100) / 100 : null);
export const secondsOf = (minutes: number | null): number | null => (minutes ? Math.round(minutes * 60) : null);

// ---------------------------------------------------------------------------
// Curso
// ---------------------------------------------------------------------------

/** Lo que dice qué trae una clase. Un video de la clase no es además un documento. */
export const lessonContentSelect = {
  videoUrl: true,
  videoEmbed: true,
  videoAssetId: true,
  _count: { select: { assets: { where: { videoForLessons: { none: {} } } } } }
} satisfies Prisma.LessonSelect;

export function lessonKind(lesson: Prisma.LessonGetPayload<{ select: typeof lessonContentSelect }>): LessonKind {
  const documents = lesson._count.assets > 0;
  if (lesson.videoAssetId || lesson.videoUrl || lesson.videoEmbed) {
    return documents ? "MIXED" : "VIDEO";
  }
  return documents ? "RESOURCE" : "TEXT";
}

const editorSelect = {
  ...openedSelect,
  excerpt: true,
  description: true,
  objectives: true,
  serviceLine: true,
  level: true,
  durationSec: true,
  version: true,
  audience: true,
  defaultDueDays: true,
  certificateEnabled: true,
  certificateValidityMonths: true,
  certificateHours: true,
  requiresSession: true,
  surveyMode: true,
  approvedByName: true,
  approvedAt: true,
  reviewRequestedAt: true,
  updatedAt: true,
  thumbnailAsset: { select: assetLinkSelect },
  teacher: { select: personSelect },
  templateLinks: { take: 1, select: { templateId: true } },
  signatoryLinks: { orderBy: { position: "asc" }, select: { signatory: { select: { id: true, name: true, jobTitle: true } } } },
  modules: {
    orderBy: { position: "asc" },
    select: {
      id: true,
      title: true,
      lessons: {
        orderBy: [{ position: "asc" }, { id: "asc" }],
        select: { id: true, title: true, durationSec: true, ...lessonContentSelect }
      }
    }
  },
  quizzes: {
    orderBy: [{ position: "asc" }, { title: "asc" }, { id: "asc" }],
    select: {
      id: true,
      title: true,
      status: true,
      timeLimitSec: true,
      passingScorePercent: true,
      _count: {
        select: {
          questions: { where: { archivedAt: null } },
          attempts: { where: { preview: false, status: { not: "VOIDED" } } }
        }
      }
    }
  },
  prerequisites: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { requires: { select: courseSelect } } },
  serviceCourses: {
    where: { service: { status: "ACTIVE" } },
    orderBy: { createdAt: "asc" },
    select: { service: { select: serviceSelect } }
  }
} satisfies Prisma.CourseSelect;

export async function courseEditor(auth: AuthContext, courseId: string): Promise<CourseEditor> {
  const [course, people, checklists] = await Promise.all([
    getPrisma().course.findUnique({ where: { id: courseId }, select: editorSelect }),
    countBy("courseId", { courseId }, new Date()),
    courseChecklists([courseId])
  ]);
  if (!course || !canSeeCourseResults(auth, course)) {
    throw notFound("No encontramos ese curso.");
  }
  const checklist = checklists.get(courseId) ?? [];
  const pending = new Set(checklist.filter((item) => !item.done).map((item) => item.target));
  const canEdit = canEditCourse(auth, course);
  // Los archivados se quedan a la vista, al final: sus resultados siguen contando.
  const quizzes = [...course.quizzes].sort((a, b) => Number(a.status === "ARCHIVED") - Number(b.status === "ARCHIVED"));

  return {
    ...courseRef(course),
    status: course.status,
    excerpt: course.excerpt,
    description: renderHtml(course.description),
    objectives: (course.objectives ?? "").split("\n").flatMap((line) => line.trim() || []),
    serviceLine: course.serviceLine,
    level: course.level,
    minutes: minutesOf(course.durationSec),
    version: course.version,
    coverUrl: optionalAssetUrl(course.thumbnailAsset),
    audience: course.audience,
    defaultDueDays: course.defaultDueDays,
    certificateEnabled: course.certificateEnabled,
    certificateValidityMonths: course.certificateValidityMonths,
    certificateHours: numberOrNull(course.certificateHours),
    certificateTemplateId: course.templateLinks[0]?.templateId ?? null,
    signatories: course.signatoryLinks.map((link) => link.signatory),
    requiresSession: course.requiresSession,
    surveyMode: course.surveyMode,
    approvedByName: course.approvedByName,
    approvedAt: isoOrNull(course.approvedAt),
    teacher: personRefOrNull(course.teacher),
    reviewRequestedAt: isoOrNull(course.reviewRequestedAt),
    reviewNote: course.reviewNote,
    updatedAt: iso(course.updatedAt),
    modules: course.modules.map((module) => ({
      id: module.id,
      title: module.title,
      lessons: module.lessons.map((lesson) => ({
        id: lesson.id,
        title: lesson.title,
        kind: lessonKind(lesson),
        minutes: minutesOf(lesson.durationSec),
        documents: lesson._count.assets,
        empty: pending.has(`lesson:${lesson.id}`)
      }))
    })),
    quizzes: quizzes.map((quiz) => ({
      id: quiz.id,
      title: quiz.title,
      status: quiz.status,
      questions: quiz._count.questions,
      minutes: minutesOf(quiz.timeLimitSec),
      passingPercent: normalizePassingPercent(numberOrNull(quiz.passingScorePercent)),
      attempts: quiz._count.attempts
    })),
    prerequisites: course.prerequisites.map((item) => courseRef(item.requires)),
    services: course.serviceCourses.map((item) => serviceRef(item.service)),
    people: countsOf(people, courseId).enrolled,
    checklist,
    canEdit,
    canPublish: canEdit && can(auth, "COURSES_PUBLISH")
  };
}

// ---------------------------------------------------------------------------
// Clase
// ---------------------------------------------------------------------------

/** Cambia cada vez que cambia el texto. Con eso se sabe si alguien lo movió en otra ventana. */
export const textMark = (body: string | null): string => createHash("sha256").update(body ?? "").digest("base64url").slice(0, 16);

export async function lessonEditor(auth: AuthContext, lessonId: string): Promise<LessonEditor> {
  const lesson = await getPrisma().lesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      courseId: true,
      moduleId: true,
      title: true,
      body: true,
      videoUrl: true,
      videoEmbed: true,
      videoAsset: { select: fileSelect },
      durationSec: true,
      assets: {
        where: { videoForLessons: { none: {} } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: fileSelect
      },
      course: { select: { teacherId: true, lessons: { orderBy: LESSON_ORDER, select: { id: true } } } }
    }
  });
  if (!lesson || !canSeeCourseResults(auth, lesson.course)) {
    throw notFound("No encontramos esa clase.");
  }
  const all = lesson.course.lessons.map((item) => item.id);
  const index = all.indexOf(lesson.id);
  return {
    id: lesson.id,
    courseId: lesson.courseId,
    moduleId: lesson.moduleId,
    title: lesson.title,
    body: renderHtml(lesson.body),
    textMark: textMark(lesson.body),
    videoUrl: videoLink(lesson),
    videoFile: fileLinkOrNull(lesson.videoAsset),
    video: lessonVideo(lesson),
    minutes: minutesOf(lesson.durationSec),
    documents: lesson.assets.map(fileLink),
    position: index + 1,
    total: all.length,
    previousId: all[index - 1] ?? null,
    nextId: all[index + 1] ?? null
  };
}

/** El enlace que se puede corregir. A veces lo que se pegó es el código para incrustar. */
function videoLink(lesson: { videoUrl: string | null; videoEmbed: string | null }): string | null {
  const saved = lesson.videoUrl || lesson.videoEmbed || null;
  const source = saved?.includes("<") ? parseVideo(saved) : null;
  return source ? (source.provider === "FILE" ? source.url : source.embedUrl) : saved;
}
