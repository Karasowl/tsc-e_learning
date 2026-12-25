/** Armar cursos: datos, secciones, clases y publicación. Contrato, sección 9. */
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { CourseAdminRow, CourseEditor, CourseOption, LessonEditor, Ok, Page } from "../contract.js";
import { authorize, authorizeStaff, type AuthContext } from "../lib/auth.js";
import { copyCourse, copyLesson } from "../lib/course-copy.js";
import { courseEditor, courseOf, editCourse, lessonEditor, openCourse } from "../lib/course-editor.js";
import {
  archiveCourse,
  createCourse,
  deleteCourse,
  publishCourse,
  requestReview,
  restoreCourse,
  returnCourse,
  unpublishCourse
} from "../lib/course-life.js";
import { savePrerequisites, updateCourse } from "../lib/course-settings.js";
import { TITLE_MAX, addLesson, addModule, changeLesson, removeLesson, removeModule, saveOrder } from "../lib/course-structure.js";
import { RETURNED } from "../lib/dashboard-tasks.js";
import { dayField } from "../lib/day-input.js";
import { blankToNull } from "../lib/fields.js";
import { conflict, idParams, notFound, pageArgs, pageQuery, pageResult, parse } from "../lib/http.js";
import { courseAdminRows } from "../lib/rows.js";
import { courseScope, givableCourses } from "../lib/scope.js";
import { matchesSearch } from "../lib/search.js";
import { MAX_MB, removeUnusedAssets, withUpload } from "../lib/uploads.js";
import { VIDEO_HELP, parseVideo } from "../lib/video.js";
import { courseRef, courseSelect } from "../lib/views.js";

const id = z.string().min(1).max(60);
const title = z.string().trim().min(1).max(TITLE_MAX);
const search = z.string().trim().max(120).optional();
const kind = z.enum(["COURSE", "SITE_ORDERS"]);
const excerpt = blankToNull(400).exactOptional();
const serviceLine = blankToNull(120).exactOptional();
const minutes = z.number().min(0).max(60_000).nullable().exactOptional();
const richText = z
  .string()
  .max(200_000, "Este texto pesa demasiado. Si pegaste imágenes, quítalas y súbelas con el botón de imagen.")
  .nullable()
  .exactOptional();
const note = blankToNull(1000);
const audience = z.enum(["SELECTED", "EVERYONE", "SERVICE"]).exactOptional();

const listQuery = pageQuery.extend({
  search,
  status: z.enum(["DRAFT", "RETURNED", "IN_REVIEW", "PUBLISHED", "ARCHIVED"]).optional(),
  kind: kind.optional(),
  teacherId: id.optional()
});
const optionsQuery = z.object({ search, published: z.enum(["0", "1"]).optional(), give: z.enum(["0", "1"]).optional() });
/** Suficientes para un menú. Si hay más, se llega a ellos buscando. */
const OPTIONS_MAX = 500;

// El título de unas consignas puede venir vacío: se les sugiere el de su servicio.
const newCourse = z.object({ title: z.string().trim().max(TITLE_MAX), kind, serviceId: id.exactOptional(), serviceLine, excerpt, audience });

/** Todo es opcional: solo se toca lo que viene. */
const courseChanges = z.object({
  title: title.exactOptional(),
  excerpt,
  description: richText,
  // Cada objetivo ocupa un renglón.
  objectives: z
    .array(z.string().max(300))
    .max(20)
    .transform((items) => items.map((item) => item.replace(/\s+/g, " ").trim()).filter(Boolean))
    .exactOptional(),
  serviceLine,
  level: blankToNull(120).exactOptional(),
  minutes,
  audience,
  defaultDueDays: z.number().int().min(1).max(365).nullable().exactOptional(),
  certificateEnabled: z.boolean().exactOptional(),
  certificateValidityMonths: z.number().int().min(1).max(120).nullable().exactOptional(),
  certificateHours: z.number().min(0.5).max(999).nullable().exactOptional(),
  certificateTemplateId: id.nullable().exactOptional(),
  signatoryIds: z
    .array(id)
    .max(3, "En la hoja caben tres firmantes.")
    .transform((ids) => [...new Set(ids)])
    .exactOptional(),
  requiresSession: z.boolean().exactOptional(),
  surveyMode: z.enum(["NEVER", "SOMETIMES", "ALWAYS"]).exactOptional(),
  approvedByName: blankToNull(120).exactOptional(),
  approvedAt: dayField,
  teacherId: id.nullable().exactOptional()
});

const orderInput = z.object({ modules: z.array(z.object({ id, lessonIds: z.array(id).max(1000) })).max(200) });
const prerequisitesInput = z.object({
  courseIds: z
    .array(id)
    .max(10)
    .transform((ids) => [...new Set(ids)])
});
const moduleInput = z.object({ title });

const newLesson = z.object({
  title,
  moduleId: id.exactOptional(),
  body: richText,
  videoUrl: blankToNull(2000)
    .refine((value) => value === null || parseVideo(value) !== null, VIDEO_HELP)
    .exactOptional(),
  videoAssetId: id.nullable().exactOptional(),
  minutes
});
const lessonChanges = newLesson.extend({ title: title.exactOptional(), textMark: z.string().max(60).exactOptional() });

const NO_MODULE = "Esa sección ya no existe.";
const courseOfModule = (auth: AuthContext, moduleId: string) => courseOf(auth, { modules: { some: { id: moduleId } } }, NO_MODULE);
const courseOfLesson = (auth: AuthContext, lessonId: string) =>
  courseOf(auth, { lessons: { some: { id: lessonId } } }, "Esa clase ya no existe.");

export async function registerAuthoringRoutes(server: FastifyInstance) {
  // -------------------------------------------------------------------------
  // Listas
  // -------------------------------------------------------------------------

  server.get("/admin/courses", async (request): Promise<Page<CourseAdminRow>> => {
    const auth = await authorizeStaff(request);
    const query = parse(listQuery, request.query);
    const { status, teacherId } = query;
    const courses = await getPrisma().course.findMany({
      where: {
        AND: [
          courseScope(auth),
          status === "RETURNED" ? RETURNED : status ? { status } : {},
          { ...(query.kind && { kind: query.kind }), ...(teacherId && { teacherId }) }
        ]
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        title: true,
        serviceLine: true,
        status: true,
        teacher: { select: { displayName: true } },
        serviceCourses: { where: { service: { status: "ACTIVE" } }, select: { service: { select: { name: true } } } }
      }
    });
    const found = courses.filter((course) =>
      matchesSearch(
        query.search,
        course.title,
        course.serviceLine,
        course.teacher?.displayName,
        ...course.serviceCourses.map((item) => item.service.name)
      )
    );
    const archived = found.filter((course) => course.status === "ARCHIVED");
    const inOrder = [...found.filter((course) => course.status !== "ARCHIVED"), ...archived].map((course) => course.id);
    const { skip, take } = pageArgs(query);
    const shown = inOrder.slice(skip, skip + take);
    const rows = await courseAdminRows(auth, { where: { id: { in: shown } }, now: new Date() });
    return pageResult(
      rows.sort((a, b) => shown.indexOf(a.id) - shown.indexOf(b.id)),
      inOrder.length,
      query
    );
  });

  server.get("/admin/courses/options", async (request): Promise<CourseOption[]> => {
    const auth = await authorizeStaff(request);
    const query = parse(optionsQuery, request.query);
    const courses = await getPrisma().course.findMany({
      where: {
        AND: [
          query.give === "1" ? await givableCourses(auth) : courseScope(auth),
          { status: query.published === "1" ? "PUBLISHED" : { not: "ARCHIVED" } }
        ]
      },
      orderBy: [{ title: "asc" }, { id: "asc" }],
      select: { ...courseSelect, status: true, defaultDueDays: true, requiresSession: true }
    });
    return courses
      .filter((course) => matchesSearch(query.search, course.title))
      .slice(0, OPTIONS_MAX)
      .map((course) => ({
        ...courseRef(course),
        status: course.status,
        dueDays: course.defaultDueDays,
        requiresSession: course.requiresSession
      }));
  });

  // -------------------------------------------------------------------------
  // Un curso y sus datos
  // -------------------------------------------------------------------------

  server.post("/admin/courses", async (request, reply): Promise<CourseEditor> => {
    const auth = await authorize(request, "COURSES_CREATE");
    const courseId = await createCourse(auth, parse(newCourse, request.body));
    reply.code(201);
    return courseEditor(auth, courseId);
  });

  server.get("/admin/courses/:id", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    return courseEditor(auth, parse(idParams, request.params).id);
  });

  server.put("/admin/courses/:id", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const course = parse(idParams, request.params);
    await updateCourse(auth, course.id, parse(courseChanges, request.body));
    return courseEditor(auth, course.id);
  });

  server.post("/admin/courses/:id/cover", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const course = parse(idParams, request.params);
    return withUpload(request, { kinds: ["IMAGE"], maxMb: MAX_MB.IMAGE }, async ({ file }) => {
      const previous = await editCourse(auth, course.id, async (tx) => {
        const { thumbnailAssetId } = await tx.course.findUniqueOrThrow({ where: course, select: { thumbnailAssetId: true } });
        const cover = await file.save({ private: false, uploadedById: auth.userId, courseId: course.id }, tx);
        await tx.course.update({ where: course, data: { thumbnailAssetId: cover.id } });
        return thumbnailAssetId;
      });
      await removeUnusedAssets([previous]);
      return courseEditor(auth, course.id);
    });
  });

  server.delete("/admin/courses/:id/cover", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const course = parse(idParams, request.params);
    const previous = await editCourse(auth, course.id, async (tx) => {
      const { thumbnailAssetId } = await tx.course.findUniqueOrThrow({ where: course, select: { thumbnailAssetId: true } });
      await tx.course.update({ where: course, data: { thumbnailAssetId: null } });
      return thumbnailAssetId;
    });
    await removeUnusedAssets([previous]);
    return courseEditor(auth, course.id);
  });

  server.put("/admin/courses/:id/prerequisites", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const course = parse(idParams, request.params);
    await savePrerequisites(auth, course.id, parse(prerequisitesInput, request.body).courseIds);
    return courseEditor(auth, course.id);
  });

  server.post("/admin/courses/:id/duplicate", async (request, reply): Promise<CourseEditor> => {
    const auth = await authorize(request, "COURSES_CREATE");
    const course = parse(idParams, request.params);
    const input = parse(z.object({ title: blankToNull(TITLE_MAX).optional() }), request.body ?? {});
    const copyId = await copyCourse(auth, course.id, input.title ?? null);
    reply.code(201);
    return courseEditor(auth, copyId);
  });

  server.delete("/admin/courses/:id", async (request): Promise<Ok> => {
    const auth = await authorizeStaff(request);
    await deleteCourse(auth, parse(idParams, request.params).id);
    return { ok: true };
  });

  // -------------------------------------------------------------------------
  // En qué va
  // -------------------------------------------------------------------------

  server.post("/admin/courses/:id/publish", async (request): Promise<CourseEditor> => {
    const auth = await authorize(request, "COURSES_PUBLISH");
    const { id } = parse(idParams, request.params);
    const { seenAt } = parse(z.object({ seenAt: z.coerce.date().optional() }), request.body ?? {});
    const course = await openCourse(auth, id);
    if (course.status === "IN_REVIEW" && seenAt && course.updatedAt > seenAt) {
      throw conflict("Cambió mientras lo revisabas. Vuelve a leerlo antes de publicarlo.", "CHANGED");
    }
    await publishCourse(auth, course.id);
    return courseEditor(auth, course.id);
  });

  server.post("/admin/courses/:id/request-review", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const course = parse(idParams, request.params);
    const input = parse(z.object({ note: note.optional() }), request.body ?? {});
    await requestReview(auth, course.id, input.note ?? null);
    return courseEditor(auth, course.id);
  });

  server.post("/admin/courses/:id/return", async (request): Promise<CourseEditor> => {
    const auth = await authorize(request, "COURSES_PUBLISH");
    const course = parse(idParams, request.params);
    const input = parse(z.object({ note: z.string().trim().min(1).max(1000) }), request.body);
    await returnCourse(auth, course.id, input.note);
    return courseEditor(auth, course.id);
  });

  server.post("/admin/courses/:id/unpublish", async (request): Promise<CourseEditor> => {
    const auth = await authorize(request, "COURSES_PUBLISH");
    const course = parse(idParams, request.params);
    await unpublishCourse(auth, course.id);
    return courseEditor(auth, course.id);
  });

  server.post("/admin/courses/:id/archive", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const course = parse(idParams, request.params);
    await archiveCourse(auth, course.id);
    return courseEditor(auth, course.id);
  });

  server.post("/admin/courses/:id/restore", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const course = parse(idParams, request.params);
    await restoreCourse(auth, course.id);
    return courseEditor(auth, course.id);
  });

  // -------------------------------------------------------------------------
  // Secciones
  // -------------------------------------------------------------------------

  server.put("/admin/courses/:id/order", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const course = parse(idParams, request.params);
    const { modules } = parse(orderInput, request.body);
    await editCourse(auth, course.id, (tx) => saveOrder(tx, course.id, modules));
    return courseEditor(auth, course.id);
  });

  server.post("/admin/courses/:id/modules", async (request, reply): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const course = parse(idParams, request.params);
    const input = parse(moduleInput, request.body);
    await editCourse(auth, course.id, (tx) => addModule(tx, course.id, input.title));
    reply.code(201);
    return courseEditor(auth, course.id);
  });

  server.put("/admin/modules/:id", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const module = parse(idParams, request.params);
    const input = parse(moduleInput, request.body);
    const courseId = await courseOfModule(auth, module.id);
    await editCourse(auth, courseId, async (tx) => {
      const { count } = await tx.courseModule.updateMany({ where: module, data: input });
      if (count === 0) {
        throw notFound(NO_MODULE);
      }
    });
    return courseEditor(auth, courseId);
  });

  server.delete("/admin/modules/:id", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const module = parse(idParams, request.params);
    const courseId = await courseOfModule(auth, module.id);
    await editCourse(auth, courseId, (tx) => removeModule(tx, courseId, module.id));
    return courseEditor(auth, courseId);
  });

  // -------------------------------------------------------------------------
  // Clases
  // -------------------------------------------------------------------------

  server.post("/admin/courses/:id/lessons", async (request, reply): Promise<LessonEditor> => {
    const auth = await authorizeStaff(request);
    const course = parse(idParams, request.params);
    const lesson = parse(newLesson, request.body);
    const lessonId = await editCourse(auth, course.id, (tx) => addLesson(tx, auth, { courseId: course.id, lesson }));
    reply.code(201);
    return lessonEditor(auth, lessonId);
  });

  server.get("/admin/lessons/:id", async (request): Promise<LessonEditor> => {
    const auth = await authorizeStaff(request);
    return lessonEditor(auth, parse(idParams, request.params).id);
  });

  server.put("/admin/lessons/:id", async (request): Promise<LessonEditor> => {
    const auth = await authorizeStaff(request);
    const lesson = parse(idParams, request.params);
    const changes = parse(lessonChanges, request.body);
    const courseId = await courseOfLesson(auth, lesson.id);
    const unused = await editCourse(auth, courseId, (tx) => changeLesson(tx, auth, { courseId, lessonId: lesson.id, changes }));
    await removeUnusedAssets([unused]);
    return lessonEditor(auth, lesson.id);
  });

  server.delete("/admin/lessons/:id", async (request): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const lesson = parse(idParams, request.params);
    const courseId = await courseOfLesson(auth, lesson.id);
    const unused = await editCourse(auth, courseId, (tx, course) => removeLesson(tx, course, lesson.id));
    await removeUnusedAssets(unused);
    return courseEditor(auth, courseId);
  });

  server.post("/admin/lessons/:id/duplicate", async (request, reply): Promise<CourseEditor> => {
    const auth = await authorizeStaff(request);
    const lesson = parse(idParams, request.params);
    const courseId = await courseOfLesson(auth, lesson.id);
    await copyLesson(auth, courseId, lesson.id);
    reply.code(201);
    return courseEditor(auth, courseId);
  });
}
