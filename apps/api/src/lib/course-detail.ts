/** La ficha de un curso, como la ve quien lo lleva o el personal en vista previa. */
import { getPrisma } from "@tsc-capacita/db";
import type { CourseDetail, FileLink } from "../contract.js";
import { EVER_ACCREDITED, learnerCourses } from "./course-cards.js";
import { courseLessons, toMinutes, type LearnerLesson } from "./course-lessons.js";
import { closeExpiredAttempts } from "./exam-closing.js";
import { renderHtml } from "./rich-text.js";
import { getSettings } from "./settings.js";
import { countable } from "./survey-results.js";
import { mergeTopics, readTopics } from "./topics.js";
import { courseRef, courseSelect, fileLink, fileSelect, iso, isoOrNull, personRef, personSelect } from "./views.js";

/** Quien llama ya comprobó que esa persona puede ver el curso. */
export async function courseDetail(userId: string, courseId: string, now: Date): Promise<CourseDetail> {
  const prisma = getPrisma();
  await closeExpiredAttempts(now, userId);
  const [[mine], { stop, lessons }, course, opinions, { surveys }] = await Promise.all([
    learnerCourses(prisma, { userId, courseId, now }),
    courseLessons(prisma, { userId, courseId }),
    prisma.course.findUniqueOrThrow({
      where: { id: courseId },
      select: {
        description: true,
        objectives: true,
        version: true,
        teacher: { select: { ...personSelect, bio: true } },
        approvedByName: true,
        approvedAt: true,
        certificateEnabled: true,
        certificateValidityMonths: true,
        requiresSession: true,
        prerequisites: {
          where: { requires: { status: { not: "ARCHIVED" } } },
          orderBy: { createdAt: "asc" },
          select: {
            requires: {
              select: { ...courseSelect, enrollments: { where: { userId, ...EVER_ACCREDITED }, select: { id: true } } }
            }
          }
        },
        reviews: { where: { userId }, select: { rating: true, body: true } }
      }
    }),
    prisma.courseReview.findMany({
      where: { courseId, status: "APPROVED", rating: { not: null } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { userId: true, courseId: true, rating: true }
    }),
    getSettings()
  ]);
  // De una en una se sabría qué puso cada quien.
  const stars = countable(opinions, surveys.minResponses).map((opinion) => opinion.rating!);
  const { card, exams, reinforcements, enrollment, canRenew } = mine!;
  const [reinforcement] = reinforcements;
  const review = course.reviews[0];

  return {
    ...card,
    description: renderHtml(course.description),
    objectives: (course.objectives ?? "").split("\n").flatMap((line) => line.trim() || []),
    version: course.version,
    instructor: course.teacher && { ...personRef(course.teacher), bio: course.teacher.bio },
    approvedByName: course.approvedByName,
    approvedAt: isoOrNull(course.approvedAt),
    certificateEnabled: course.certificateEnabled,
    validityMonths: course.certificateValidityMonths,
    modules: byModule(lessons),
    examList: exams,
    documents: await openDocuments(courseId, lessons, stop),
    prerequisites: course.prerequisites.map(({ requires }) => ({
      ...courseRef(requires),
      done: requires.enrollments.length > 0
    })),
    reinforcement: reinforcement
      ? {
          topics: mergeTopics(reinforcements.map((item) => readTopics(item.topics))),
          assigneeName: reinforcement.assignee?.displayName ?? null,
          scheduledFor: isoOrNull(reinforcement.scheduledFor),
          createdAt: iso(reinforcement.createdAt)
        }
      : null,
    trainedAt: isoOrNull(enrollment?.trainedAt),
    requiresSession: course.requiresSession,
    canRenew,
    review: {
      average: stars.length === 0 ? null : Math.round((stars.reduce((sum, value) => sum + value, 0) / stars.length) * 10) / 10,
      count: stars.length,
      mine: review?.rating ? { rating: review.rating, body: review.body } : null
    },
    preview: enrollment === null
  };
}

/** Las clases ya vienen en orden. Las que se quedaron sin sección cierran la lista. */
function byModule(lessons: LearnerLesson[]): CourseDetail["modules"] {
  const modules = new Map<string, CourseDetail["modules"][number]>();
  for (const lesson of lessons) {
    const { id, title } = lesson.module ?? { id: "otras", title: "Otras clases" };
    const module = modules.get(id) ?? { id, title, lessons: [] };
    module.lessons.push({
      id: lesson.id,
      title: lesson.title,
      kind: lesson.kind,
      minutes: toMinutes(lesson.durationSec),
      done: lesson.done,
      locked: lesson.lockReason !== null
    });
    modules.set(id, module);
  }
  return [...modules.values()];
}

/** Primero los del curso y luego los de cada clase abierta, en su orden. */
async function openDocuments(courseId: string, lessons: LearnerLesson[], stop: string | null): Promise<FileLink[]> {
  const open = lessons.filter((lesson) => lesson.lockReason === null).map((lesson) => lesson.id);
  const files = await getPrisma().asset.findMany({
    where: {
      videoForLessons: { none: {} },
      OR: [
        { lessonId: { in: open } },
        // Las portadas y las imágenes de los textos también son del curso, pero no son documentos.
        // La evidencia de una capacitación tampoco: ahí salen otras personas.
        ...(stop === null || open.length > 0
          ? [{ courseId, lessonId: null, private: true, sessionEvidence: { none: {} } }]
          : [])
      ]
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { ...fileSelect, lessonId: true }
  });
  return [null, ...open].flatMap((lessonId) =>
    files
      // Un video suelto del curso es uno que se cambió por otro.
      .filter((file) => file.lessonId === lessonId && (lessonId !== null || !file.mimeType?.startsWith("video/")))
      .map(fileLink)
  );
}
