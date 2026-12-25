/** Lo que pasa cuando una persona termina una clase: puntos, racha, avance y constancia. */
import type { LessonCompleted } from "../contract.js";
import { refreshProgress } from "./completion.js";
import { courseLessons } from "./course-lessons.js";
import { XP_LESSON_COMPLETED, detectAscension, grantXp, totalXp } from "./gamification.js";
import { visibleStreak } from "./gating.js";
import { holdEnrollment } from "./hold-enrollment.js";
import { conflict, notFound } from "./http.js";
import { examCards } from "./learner-state.js";
import type { Db } from "./notify.js";
import { moveStreak } from "./streak.js";

type Input = { userId: string; courseId: string; lessonId: string; now: Date };

/** Repetirlo no suma nada y contesta lo mismo. Hay que llamarla dentro de una transacción. */
export async function completeLesson(tx: Db, input: Input): Promise<LessonCompleted> {
  const { userId, courseId, lessonId, now } = input;
  // La clase primero, igual que quien la borra. En otro orden se estorbarían.
  await tx.$queryRaw`SELECT 1 FROM "Lesson" WHERE id = ${lessonId} FOR KEY SHARE`;
  if (!(await holdEnrollment(tx, userId, courseId))) {
    throw notFound("Ya no tienes asignado este curso.");
  }
  const { stop, lessons } = await courseLessons(tx, { userId, courseId });
  const lesson = lessons.find((item) => item.id === lessonId);
  if (!lesson) {
    throw notFound("Esta clase ya no existe.");
  }

  let xpDelta = 0;
  if (!lesson.done) {
    const reason = stop ?? lesson.lockReason;
    if (reason) {
      throw conflict(reason, "LOCKED");
    }
    const seen = { completedAt: now, lastSeenAt: now };
    await tx.lessonProgress.upsert({
      where: { userId_lessonId: { userId, lessonId } },
      create: { userId, lessonId, ...seen },
      update: seen
    });
    const xp = await grantXp(tx, {
      userId,
      key: `LESSON:${lessonId}`,
      points: XP_LESSON_COMPLETED,
      title: `Clase: ${lesson.title}`,
      pointsType: "lesson",
      occurredAt: now
    });
    await moveStreak(tx, { userId, now });
    const progress = await refreshProgress(tx, { userId, courseId, now });
    xpDelta = xp.xpDelta + progress.xpDelta;
  }

  const [person, enrollment, xpTotal, exams, certificate] = await Promise.all([
    tx.user.findUniqueOrThrow({ where: { id: userId }, select: { currentStreak: true, lastActiveDate: true } }),
    tx.enrollment.findUniqueOrThrow({
      where: { userId_courseId: { userId, courseId } },
      select: { status: true, progressPercent: true }
    }),
    totalXp(tx, userId),
    examCards(tx, { userId, courseIds: [courseId] }),
    tx.certificate.findFirst({
      where: { userId, courseId },
      orderBy: [{ cycle: "desc" }, { issuedAt: "desc" }],
      select: { id: true, status: true }
    })
  ]);
  const ascension = detectAscension(xpTotal - xpDelta, xpTotal);
  const courseCompleted = enrollment.status === "COMPLETED";
  return {
    progressPercent: Number(enrollment.progressPercent),
    xpDelta,
    xpTotal,
    ascendedTo: ascension.ascended ? ascension.rankName : null,
    streak: visibleStreak({ ...person, now }).days,
    nextLessonId: lessons.find((item) => !item.done && item.id !== lessonId)?.id ?? null,
    examId: exams.get(courseId)!.find((exam) => exam.state === "READY" || exam.state === "IN_PROGRESS")?.id ?? null,
    courseCompleted,
    certificateId: courseCompleted && certificate?.status === "ISSUED" ? certificate.id : null
  };
}

/** Lo mismo para quien solo revisa el curso: no se guarda nada. */
export async function previewCompletion(client: Db, input: Input): Promise<LessonCompleted> {
  const { userId, courseId, lessonId, now } = input;
  const [person, xpTotal, { lessons }, exams] = await Promise.all([
    client.user.findUniqueOrThrow({ where: { id: userId }, select: { currentStreak: true, lastActiveDate: true } }),
    totalXp(client, userId),
    courseLessons(client, { userId, courseId }),
    examCards(client, { userId, courseIds: [courseId], preview: true })
  ]);
  const next = lessons[lessons.findIndex((lesson) => lesson.id === lessonId) + 1];
  return {
    progressPercent: 0,
    xpDelta: 0,
    xpTotal,
    ascendedTo: null,
    streak: visibleStreak({ ...person, now }).days,
    nextLessonId: next?.id ?? null,
    examId: next ? null : (exams.get(courseId)![0]?.id ?? null),
    courseCompleted: false,
    certificateId: null
  };
}
