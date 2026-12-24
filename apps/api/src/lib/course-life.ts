/**
 * La vida de un curso: nace, se manda a revisión, se publica, se retira, se archiva y, si
 * nadie lo usó, se borra. Repetir un paso que ya se dio no hace nada.
 */
import type { CourseStatus } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { CourseCreateInput, CourseKind } from "../contract.js";
import { pauseCourse, syncCourse } from "./assignments.js";
import { logAdminAction, type AuditActionName } from "./audit.js";
import { can, type AuthContext } from "./auth.js";
import { granted, takeTurn } from "./batches.js";
import { courseChecklists, pendingCount } from "./course-check.js";
import { lockCourse, type OpenedCourse } from "./course-editor.js";
import { finishRecalculation, withRecalculation } from "./course-recalc.js";
import { TITLE_MAX, newSlug, syncLessonKinds } from "./course-structure.js";
import { COURSE_TEMPLATES } from "./course-templates.js";
import { HttpError, badRequest, conflict } from "./http.js";
import { notify, staffToNotify, transaction, type Db } from "./notify.js";
import { newExam } from "./quiz-rules.js";
import { assetIdsIn } from "./rich-text.js";
import { assertCanGiveAll, assertServiceInScope } from "./scope.js";
import { getSettings } from "./settings.js";
import { cutText, listText, plural } from "./text.js";
import { removeUnusedAssets } from "./uploads.js";

const STATUS_TEXT: Record<CourseStatus, string> = {
  DRAFT: "en borrador",
  IN_REVIEW: "en revisión",
  PUBLISHED: "publicado",
  ARCHIVED: "archivado"
};

/** Anota en la bitácora algo que le pasó a un curso. */
export const logCourse = (auth: AuthContext, courseId: string, action: AuditActionName, summary: string) =>
  logAdminAction({ actorId: auth.userId, action, summary, targetType: "COURSE", targetId: courseId });

const editorPath = (courseId: string) => `/gestion/cursos/${courseId}`;

// ---------------------------------------------------------------------------
// Nace
// ---------------------------------------------------------------------------

/**
 * Quien imparte el curso. Un instructor, él mismo. La administración lo elige después, salvo
 * quien solo puede tocar lo suyo: sin su nombre, no podría abrir lo que acaba de crear.
 */
export const firstTeacher = (auth: AuthContext): string | null =>
  auth.roles.includes("TEACHER") || !can(auth, "COURSES_ALL") ? auth.userId : null;

/**
 * El mismo curso pedido dos veces en menos de un minuto es un doble toque o un reintento sin
 * señal. Las dos peticiones pueden llegar juntas, así que se forman.
 */
export async function justCreated(
  tx: Db,
  course: { title: string; kind: CourseKind; teacherId: string | null; serviceId: string | null },
  now: Date
): Promise<string | null> {
  const { serviceId, ...same } = course;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`curso nuevo ${JSON.stringify(course)}`}, 0))`;
  const found = await tx.course.findFirst({
    where: {
      ...same,
      status: "DRAFT",
      createdAt: { gte: new Date(now.getTime() - 60_000) },
      ...(serviceId ? { serviceCourses: { some: { serviceId } } } : {})
    },
    orderBy: { createdAt: "desc" },
    select: { id: true }
  });
  return found?.id ?? null;
}

async function serviceFor(auth: AuthContext, serviceId: string | undefined) {
  if (!serviceId) {
    throw badRequest("Elige a qué servicio pertenecen estas consignas.", { serviceId: "Elige un servicio." });
  }
  await assertServiceInScope(auth, serviceId);
  const service = await getPrisma().service.findUniqueOrThrow({
    where: { id: serviceId },
    select: { id: true, name: true, serviceLine: true, status: true }
  });
  if (service.status !== "ACTIVE") {
    throw conflict("Ese servicio está archivado. Elige uno activo.", "ARCHIVED");
  }
  return service;
}

export async function createCourse(auth: AuthContext, input: CourseCreateInput): Promise<string> {
  const { kind } = input;
  const service = kind === "SITE_ORDERS" ? await serviceFor(auth, input.serviceId) : null;
  const title = input.title || (service ? cutText(`Consignas de ${service.name}`, TITLE_MAX) : "");
  if (!title) {
    throw badRequest("Ponle nombre al curso.", { title: "Falta este dato." });
  }
  if (!service && input.audience === "EVERYONE") {
    assertCanGiveAll(auth);
  }
  const settings = await getSettings();
  const teacherId = firstTeacher(auth);
  const { sections, examTitle } = COURSE_TEMPLATES[kind];

  const { id, isNew } = await transaction(async (tx) => {
    const now = new Date();
    const twin = await justCreated(tx, { title, kind, teacherId, serviceId: service?.id ?? null }, now);
    if (twin) {
      return { id: twin, isNew: false };
    }
    const course = await tx.course.create({
      data: {
        title,
        slug: newSlug(title),
        kind,
        teacherId,
        excerpt: input.excerpt ?? null,
        serviceLine: input.serviceLine ?? service?.serviceLine ?? null,
        audience: service ? "SERVICE" : (input.audience ?? "SELECTED"),
        defaultDueDays: settings.deadlines.defaultDueDays,
        ...(service ? { serviceCourses: { create: { serviceId: service.id } } } : {}),
        ...(examTitle ? { quizzes: { create: { ...newExam(settings), title: examTitle, slug: newSlug(examTitle) } } } : {})
      },
      select: { id: true }
    });
    let place = 0;
    for (const [index, section] of sections.entries()) {
      await tx.courseModule.create({
        data: {
          courseId: course.id,
          title: section.title,
          position: index + 1,
          lessons: {
            create: section.lessons.map((lesson) => ({
              ...lesson,
              courseId: course.id,
              slug: newSlug(lesson.title),
              kind: "TEXT" as const,
              position: (place += 1)
            }))
          }
        }
      });
    }
    return { id: course.id, isNew: true };
  });

  if (isNew) {
    const what = service ? `las consignas "${title}" del servicio ${service.name}` : `el curso "${title}"`;
    await logCourse(auth, id, "COURSE_CREATED", `Creó ${what}.`);
  }
  return id;
}

// ---------------------------------------------------------------------------
// Cambia de estado
// ---------------------------------------------------------------------------

type Entry = { action: AuditActionName; summary: string };

/** Da un paso con el curso apartado. `work` regresa qué anotar, o null si ya estaba así. */
async function step(
  auth: AuthContext,
  courseId: string,
  work: (tx: Db, course: OpenedCourse, now: Date) => Promise<Entry | null>
): Promise<void> {
  const { result: entry, next } = await transaction(async (tx) => {
    const now = new Date();
    await takeTurn(tx);
    const course = await lockCourse(tx, auth, courseId, now);
    return withRecalculation(tx, { courseId, now }, () => work(tx, course, now));
  });
  if (entry) {
    await logCourse(auth, courseId, entry.action, entry.summary);
  }
  await finishRecalculation(courseId, next);
}

/** Le avisa a quien imparte el curso, si no fue quien dio el paso. */
async function tellTeacher(
  tx: Db,
  auth: AuthContext,
  course: OpenedCourse,
  notice: { title: string; body: string | null; now: Date }
): Promise<void> {
  if (course.teacherId && course.teacherId !== auth.userId) {
    await notify(tx, { ...notice, userIds: [course.teacherId], kind: "SYSTEM", href: editorPath(course.id), push: true });
  }
}

export const publishCourse = (auth: AuthContext, courseId: string) =>
  step(auth, courseId, async (tx, course, now) => {
    if (course.status === "PUBLISHED") {
      return null;
    }
    if (course.status === "ARCHIVED") {
      throw conflict("Este curso está archivado. Restáuralo antes de publicarlo.", "ARCHIVED");
    }
    const checklist = (await courseChecklists([course.id], tx)).get(course.id)!;
    const missing = checklist.filter((item) => item.required && !item.done);
    if (missing.length > 0) {
      const what = missing.length === 1 ? `${missing[0]!.label}.` : `Le faltan ${missing.length} cosas.`;
      throw new HttpError(409, `Todavía no se puede publicar. ${what}`, {
        code: "INCOMPLETE",
        fields: Object.fromEntries(missing.map((item) => [item.target, item.label]))
      });
    }
    const drafts = { courseId: course.id, status: "DRAFT" } as const;
    const exams = await tx.quiz.findMany({ where: drafts, orderBy: [{ position: "asc" }, { title: "asc" }], select: { title: true } });
    // Van juntos: sin su examen, quien ya vio las clases quedaría acreditado sin presentarlo.
    await tx.quiz.updateMany({ where: drafts, data: { status: "PUBLISHED" } });
    const { version } = await tx.course.update({
      where: { id: course.id },
      data: {
        status: "PUBLISHED",
        publishedAt: course.publishedAt ?? now,
        ...(course.publishedAt ? { version: { increment: 1 } } : {}),
        reviewRequestedAt: null,
        reviewNote: null
      },
      select: { version: true }
    });
    await syncLessonKinds(tx, course.id);
    const people = granted(await syncCourse(tx, { courseId: course.id, actorId: auth.userId, now }));
    if (course.status === "IN_REVIEW") {
      await tellTeacher(tx, auth, course, {
        title: `Tu curso "${course.title}" ya está publicado`,
        body: `Lo revisó y lo publicó ${auth.displayName}.`,
        now
      });
    }
    const names = listText(exams.map((exam) => `"${exam.title}"`));
    const withExams = exams.length > 0 ? `, con ${exams.length === 1 ? "su examen" : "sus exámenes"} ${names}` : "";
    const assigned = people > 0 ? `, y se asignó a ${plural(people, "colaborador", "colaboradores")}` : "";
    return { action: "COURSE_PUBLISHED", summary: `Publicó "${course.title}", versión ${version}${withExams}${assigned}.` };
  });

/** Para quien no puede publicar. En revisión, la nota del curso es la de quien lo manda. */
export const requestReview = (auth: AuthContext, courseId: string, note: string | null) =>
  step(auth, courseId, async (tx, course, now) => {
    if (course.status === "IN_REVIEW") {
      return null;
    }
    if (course.status !== "DRAFT") {
      throw conflict(`Este curso está ${STATUS_TEXT[course.status]}. Solo un borrador se manda a revisión.`, "NOT_DRAFT");
    }
    await tx.course.update({ where: { id: course.id }, data: { status: "IN_REVIEW", reviewRequestedAt: now, reviewNote: note } });

    const [checklists, publishers, editors] = await Promise.all([
      courseChecklists([course.id], tx),
      staffToNotify(tx, { permission: "COURSES_PUBLISH" }),
      staffToNotify(tx, { permission: "COURSES_ALL" })
    ]);
    const missing = pendingCount(checklists.get(course.id));
    await notify(tx, {
      // Publicar un curso ajeno pide los dos permisos.
      userIds: publishers.filter((id) => editors.includes(id) && id !== auth.userId),
      kind: "SYSTEM",
      title: `"${course.title}" espera tu revisión`,
      body: [
        `Lo mandó ${auth.displayName}.`,
        ...(note ? [note] : []),
        ...(missing > 0 ? [`Le ${missing === 1 ? "falta una cosa" : `faltan ${missing} cosas`} para poder publicarse.`] : [])
      ].join(" "),
      href: editorPath(course.id),
      push: true,
      now
    });
    return { action: "COURSE_REVIEW_REQUESTED", summary: `Mandó "${course.title}" a revisión${note ? `: "${note}"` : "."}` };
  });

/** De regreso a borrador, la nota del curso es la de quien lo revisó. */
export const returnCourse = (auth: AuthContext, courseId: string, note: string) =>
  step(auth, courseId, async (tx, course, now) => {
    if (course.status === "DRAFT" && course.reviewNote === note) {
      return null;
    }
    if (course.status !== "IN_REVIEW") {
      throw conflict("Este curso ya no está en revisión. Actualiza la pantalla para ver en qué va.", "NOT_IN_REVIEW");
    }
    await tx.course.update({ where: { id: course.id }, data: { status: "DRAFT", reviewRequestedAt: null, reviewNote: note } });
    await tellTeacher(tx, auth, course, { title: `Tu curso "${course.title}" regresó con comentarios`, body: note, now });
    return { action: "COURSE_REVIEW_RETURNED", summary: `Regresó "${course.title}" de revisión a borrador: "${note}"` };
  });

export const unpublishCourse = (auth: AuthContext, courseId: string) =>
  step(auth, courseId, async (tx, course) => {
    if (course.status !== "PUBLISHED") {
      return null;
    }
    await tx.course.update({ where: { id: course.id }, data: { status: "DRAFT" } });
    return { action: "COURSE_UNPUBLISHED", summary: `Retiró "${course.title}": estaba publicado y quedó en borrador.` };
  });

/** Quien no lo ha terminado queda en pausa, con su avance guardado. Lo acreditado sigue valiendo. */
export const archiveCourse = (auth: AuthContext, courseId: string) =>
  step(auth, courseId, async (tx, course, now) => {
    if (course.status === "ARCHIVED") {
      return null;
    }
    await tx.course.update({
      where: { id: course.id },
      data: { status: "ARCHIVED", ...(course.status === "IN_REVIEW" ? { reviewRequestedAt: null, reviewNote: null } : {}) }
    });
    const people = await pauseCourse(tx, { courseId: course.id, now });
    const paused = people > 0 ? ` Quedó en pausa para ${plural(people, "colaborador", "colaboradores")}.` : "";
    return { action: "COURSE_ARCHIVED", summary: `Archivó "${course.title}", que estaba ${STATUS_TEXT[course.status]}.${paused}` };
  });

export const restoreCourse = (auth: AuthContext, courseId: string) =>
  step(auth, courseId, async (tx, course) => {
    if (course.status !== "ARCHIVED") {
      return null;
    }
    await tx.course.update({ where: { id: course.id }, data: { status: "DRAFT" } });
    return { action: "COURSE_UPDATED", summary: `Restauró "${course.title}": estaba archivado y quedó en borrador.` };
  });

// ---------------------------------------------------------------------------
// Se borra
// ---------------------------------------------------------------------------

/** Solo si nadie lo llevó nunca. Lo que ya tiene historia se archiva. */
export async function deleteCourse(auth: AuthContext, courseId: string): Promise<void> {
  const { title, status, files } = await transaction(async (tx) => {
    await takeTurn(tx);
    const course = await lockCourse(tx, auth, courseId, new Date());
    // Nadie se puede inscribir ni recibir constancia mientras se cuenta.
    await tx.$executeRaw`SELECT id FROM "Course" WHERE id = ${courseId} FOR UPDATE`;
    const [enrollments, cycles, attempts, certificates] = await Promise.all([
      tx.enrollment.count({ where: { courseId } }),
      tx.enrollmentCycle.count({ where: { courseId } }),
      tx.quizAttempt.count({ where: { quiz: { courseId }, preview: false } }),
      tx.certificate.count({ where: { courseId } })
    ]);
    if (enrollments + cycles + attempts + certificates > 0) {
      const who = enrollments > 0 ? ` Lo ${enrollments === 1 ? "tiene" : "tienen"} ${plural(enrollments, "colaborador", "colaboradores")}.` : "";
      throw conflict(`Este curso ya se usó y borrarlo se llevaría su historia.${who} Archívalo y deja de verse sin perder nada.`, "IN_USE");
    }
    const files = await courseFiles(tx, courseId);
    await tx.course.delete({ where: { id: courseId } });
    return { ...course, files };
  });
  await removeUnusedAssets(files);
  await logCourse(auth, courseId, "COURSE_DELETED", `Borró "${title}", que estaba ${STATUS_TEXT[status]}. Nadie lo había llevado.`);
}

/** Todo archivo que usa un curso, también las imágenes dentro de sus textos. */
async function courseFiles(tx: Db, courseId: string): Promise<string[]> {
  const [assets, course] = await Promise.all([
    tx.asset.findMany({
      where: {
        OR: [
          { courseId },
          { lesson: { courseId } },
          { videoForLessons: { some: { courseId } } },
          { thumbnailForCourses: { some: { id: courseId } } },
          { questionImages: { some: { quiz: { courseId } } } }
        ]
      },
      select: { id: true }
    }),
    tx.course.findUniqueOrThrow({ where: { id: courseId }, select: { description: true, lessons: { select: { body: true } } } })
  ]);
  return [
    ...assets.map((asset) => asset.id),
    ...[course.description, ...course.lessons.map((lesson) => lesson.body)].flatMap((text) => assetIdsIn(text))
  ];
}
