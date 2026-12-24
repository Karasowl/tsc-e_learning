/** Lo que ve quien se capacita: inicio, cursos y clases. Contrato, sección 6. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { CourseCard, CourseDetail, LearnerHome, LessonCompleted, LessonDetail } from "../contract.js";
import { announcementsFor } from "../lib/announcements.js";
import { assetLinkSelect } from "../lib/asset-urls.js";
import { renewEnrollment } from "../lib/assignments.js";
import { authenticate, isStaff, type AuthContext } from "../lib/auth.js";
import { completeLesson, previewCompletion } from "../lib/complete-lesson.js";
import { countBy, countsOf, toCompliance } from "../lib/compliance.js";
import { EVER_ACCREDITED, canRenew, learnerCourses } from "../lib/course-cards.js";
import { courseDetail } from "../lib/course-detail.js";
import { courseLessons, courseStop, toMinutes } from "../lib/course-lessons.js";
import { closeExpiredAttempts } from "../lib/exam-closing.js";
import { visibleStreak } from "../lib/gating.js";
import { rankInfo, totalXp } from "../lib/gamification.js";
import { holdEnrollment } from "../lib/hold-enrollment.js";
import { conflict, forbidden, idParams, notFound, optionalText, parse, previewQuery } from "../lib/http.js";
import { byUrgency, homeNext } from "../lib/learner-home.js";
import { examCards } from "../lib/learner-state.js";
import { transaction, type Db } from "../lib/notify.js";
import { renderHtml } from "../lib/rich-text.js";
import { canSeeCourseResults, givableCourses } from "../lib/scope.js";
import { getSettings } from "../lib/settings.js";
import { endOfLocalDay, formatLongDate, startOfLocalDay } from "../lib/time.js";
import { upcomingSessions } from "../lib/upcoming-sessions.js";
import { lessonVideo } from "../lib/video.js";
import {
  activeServicesSelect,
  courseRef,
  courseSelect,
  fileLink,
  fileSelect,
  personRef,
  personSelect,
  serviceRefOrNull
} from "../lib/views.js";

const reviewInput = z.object({ rating: z.number().int().min(1).max(5), body: optionalText(1000) });
const lessonQuery = previewQuery.extend({ ahead: z.enum(["0", "1"]).optional() });

const accessSelect = (userId: string) =>
  ({ ...courseSelect, teacherId: true, enrollments: { where: { userId }, select: { id: true } } }) satisfies Prisma.CourseSelect;

type CourseAccess = Prisma.CourseGetPayload<{ select: ReturnType<typeof accessSelect> }>;

/**
 * Lo abre quien lo tiene asignado y, en vista previa, el personal que lo imparte o que se lo
 * puede dar a su gente: hay que poder repasar una clase con quien reprobó. Para los demás no existe.
 */
async function accessTo(auth: AuthContext, course: CourseAccess | undefined | null, asked: boolean, message: string) {
  const enrolled = course ? course.enrollments.length > 0 : false;
  const inside = course && (!enrolled || asked) ? canSeeCourseResults(auth, course) || (await canGive(auth, course.id)) : false;
  if (!course || (!enrolled && !inside)) {
    throw notFound(message);
  }
  const preview = !enrolled || inside;
  // Quien lo arma y también lo lleva ve la vista previa sin su propio avance.
  return { course, preview, viewerId: enrolled && preview ? NOBODY : auth.userId };
}

/** Un id que nadie tiene: el curso sale como a quien apenas lo va a empezar. */
const NOBODY = "vista-previa";

async function canGive(auth: AuthContext, courseId: string): Promise<boolean> {
  return isStaff(auth) && (await getPrisma().course.count({ where: { AND: [{ id: courseId }, await givableCourses(auth)] } })) > 0;
}

async function courseAccess(auth: AuthContext, courseId: string, preview = false) {
  const course = await getPrisma().course.findUnique({ where: { id: courseId }, select: accessSelect(auth.userId) });
  return accessTo(auth, course, preview, "No encontramos ese curso en tu lista.");
}

async function lessonAccess(auth: AuthContext, lessonId: string, preview = false) {
  const lesson = await getPrisma().lesson.findUnique({
    where: { id: lessonId },
    select: { course: { select: accessSelect(auth.userId) } }
  });
  return accessTo(auth, lesson?.course, preview, "No encontramos esa clase. Regresa a tu curso.");
}

export async function registerLearningRoutes(server: FastifyInstance) {
  server.get("/me/home", async (request): Promise<LearnerHome> => {
    const auth = await authenticate(request);
    const { userId } = auth;
    const prisma = getPrisma();
    const now = new Date();
    await closeExpiredAttempts(now, userId);
    const [person, courses, counts, xp, sessions, announcements, settings] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { ...personSelect, ...activeServicesSelect, currentStreak: true, lastActiveDate: true }
      }),
      learnerCourses(prisma, { userId, now }),
      countBy("userId", { userId }, now),
      totalXp(prisma, userId),
      upcomingSessions(userId, now, 3),
      announcementsFor(userId, 3),
      getSettings()
    ]);
    const mine = countsOf(counts, userId);
    const sorted = byUrgency(courses);
    const { name, jobTitle, photoUrl } = personRef(person);
    return {
      name,
      jobTitle,
      photoUrl,
      service: serviceRefOrNull(person.serviceAssignments[0]?.service),
      next: homeNext(sorted),
      summary: { ...toCompliance(mine, settings.light), overdue: mine.overdue },
      courses: sorted.map((course) => course.card),
      rank: rankInfo(xp),
      streak: visibleStreak({ ...person, now }),
      sessions,
      announcements,
      expiring: sorted
        .filter((course) => course.canRenew && course.card.status === "COMPLETED")
        .map(({ card, accreditedDaysLeft }) => ({
          courseId: card.id,
          title: card.title,
          validUntil: card.accreditedUntil!,
          daysLeft: accreditedDaysLeft!
        }))
    };
  });

  server.get("/me/courses", async (request): Promise<CourseCard[]> => {
    const { userId } = await authenticate(request);
    const now = new Date();
    await closeExpiredAttempts(now, userId);
    return byUrgency(await learnerCourses(getPrisma(), { userId, now })).map((course) => course.card);
  });

  server.get("/courses/:id", async (request): Promise<CourseDetail> => {
    const auth = await authenticate(request);
    const { id } = parse(idParams, request.params);
    const { viewerId } = await courseAccess(auth, id, parse(previewQuery, request.query).preview === "1");
    return courseDetail(viewerId, id, new Date());
  });

  // No anota que la abrió: el teléfono pide las que siguen por adelantado, para que quien se
  // queda sin señal termine una clase y pueda seguir. Un curso detenido no adelanta nada.
  server.get("/lessons/:id", async (request): Promise<LessonDetail> => {
    const auth = await authenticate(request);
    const { id } = parse(idParams, request.params);
    const query = parse(lessonQuery, request.query);
    const { course, preview, viewerId: userId } = await lessonAccess(auth, id, query.preview === "1");
    const prisma = getPrisma();
    const { enrollment, stop, lessons } = await courseLessons(prisma, { userId, courseId: course.id });
    const index = lessons.findIndex((item) => item.id === id);
    const lesson = lessons[index]!;
    if (lesson.lockReason && (stop || query.ahead !== "1")) {
      throw conflict(lesson.lockReason, "LOCKED");
    }
    const [content, exams] = await Promise.all([
      prisma.lesson.findUniqueOrThrow({
        where: { id },
        select: {
          body: true,
          videoUrl: true,
          videoEmbed: true,
          videoAsset: { select: { ...assetLinkSelect, mimeType: true } },
          assets: {
            where: { videoForLessons: { none: {} } },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: fileSelect
          }
        }
      }),
      examCards(prisma, { userId, courseIds: [course.id], preview })
    ]);
    const exam = enrollment === "COMPLETED" ? null : exams.get(course.id)!.find((item) => item.state !== "PASSED");
    return {
      id,
      title: lesson.title,
      kind: lesson.kind,
      body: renderHtml(content.body),
      video: lessonVideo(content),
      documents: content.assets.map(fileLink),
      minutes: toMinutes(lesson.durationSec),
      done: lesson.done,
      course: courseRef(course),
      moduleTitle: lesson.module?.title ?? null,
      position: index + 1,
      total: lessons.length,
      previous: titled(lessons[index - 1]),
      next: titled(lessons[index + 1]),
      exam: titled(exam),
      preview
    };
  });

  server.post("/lessons/:id/complete", async (request): Promise<LessonCompleted> => {
    const auth = await authenticate(request);
    const { id } = parse(idParams, request.params);
    const { course, preview } = await lessonAccess(auth, id);
    const input = { userId: auth.userId, courseId: course.id, lessonId: id, now: new Date() };
    return preview ? previewCompletion(getPrisma(), input) : transaction((tx) => completeLesson(tx, input));
  });

  server.post("/courses/:id/renew", async (request): Promise<CourseDetail> => {
    const auth = await authenticate(request);
    const { id } = parse(idParams, request.params);
    const { preview } = await courseAccess(auth, id);
    if (preview) {
      throw forbidden("Este curso lo ves en vista previa. Solo lo renueva quien lo lleva.");
    }
    const now = new Date();
    const { expiringDays } = (await getSettings()).certificates;
    await transaction((tx) => renewCourse(tx, { userId: auth.userId, courseId: id, expiringDays, now }));
    return courseDetail(auth.userId, id, now);
  });

  server.post("/courses/:id/review", async (request): Promise<CourseDetail> => {
    const auth = await authenticate(request);
    const { id } = parse(idParams, request.params);
    const { rating, body } = parse(reviewInput, request.body);
    await courseAccess(auth, id);
    const mine = { courseId: id, userId: auth.userId };
    const prisma = getPrisma();
    if ((await prisma.enrollment.count({ where: { ...mine, ...EVER_ACCREDITED } })) === 0) {
      throw forbidden("Podrás opinar de este curso cuando lo acredites.");
    }
    const now = new Date();
    // La calificación cuenta en el promedio. El comentario solo lo lee quien lo escribió.
    const opinion = { rating, ...(body === undefined ? {} : { body }), status: "APPROVED" as const };
    const { count } = await prisma.courseReview.createMany({
      data: [{ ...mine, ...opinion, authorName: auth.displayName, createdAt: now }],
      skipDuplicates: true
    });
    if (count === 0) {
      await prisma.courseReview.updateMany({ where: mine, data: opinion });
    }
    return courseDetail(auth.userId, id, now);
  });
}

const titled = (item: { id: string; title: string } | null | undefined) => (item ? { id: item.id, title: item.title } : null);

/** Abre otra vuelta. Tocar dos veces el botón abre una sola. */
async function renewCourse(
  tx: Db,
  input: { userId: string; courseId: string; expiringDays: number; now: Date }
): Promise<void> {
  const { userId, courseId, expiringDays, now } = input;
  await holdEnrollment(tx, userId, courseId);
  const enrollment = await tx.enrollment.findUniqueOrThrow({
    where: { userId_courseId: { userId, courseId } },
    select: {
      id: true,
      status: true,
      accreditedAt: true,
      accreditedUntil: true,
      course: { select: { status: true, requiresSession: true, defaultDueDays: true } }
    }
  });
  const { course, status, accreditedUntil } = enrollment;
  const published = course.status === "PUBLISHED";
  const refuse = (message: string) => conflict(message, "NOT_RENEWABLE");

  const stop = courseStop({ enrollment: status, published, lock: { locked: false, lockReason: null } });
  if (stop) {
    throw refuse(stop);
  }
  if (status !== "COMPLETED") {
    if (enrollment.accreditedAt) {
      return; // Ya la está renovando.
    }
    throw refuse("Todavía no acreditas este curso. Termínalo primero.");
  }
  if (!accreditedUntil) {
    throw refuse("Lo que acreditaste en este curso no vence. No necesitas renovarlo.");
  }
  if (!canRenew({ status, accreditedUntil, published }, expiringDays, now)) {
    const from = startOfLocalDay(accreditedUntil, -expiringDays);
    throw refuse(`Todavía no hace falta. Podrás renovar este curso desde el ${formatLongDate(from)}.`);
  }
  // Renovar con tiempo no acorta el plazo: por lo menos tiene hasta que venza lo que ya acreditó.
  const { requiresSession, defaultDueDays } = course;
  const longer = !requiresSession && defaultDueDays !== null && accreditedUntil > endOfLocalDay(now, defaultDueDays);
  await renewEnrollment(tx, {
    enrollmentId: enrollment.id,
    reason: "La persona la renovó",
    closedById: userId,
    ...(longer ? { dueAt: accreditedUntil } : {}),
    now
  });
}
