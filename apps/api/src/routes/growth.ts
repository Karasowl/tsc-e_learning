/** Lo que lleva hecho una persona y a dónde va: crecimiento, constancias y sesiones propias. Contrato, sección 6. */
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AttemptRow, CourseCard, Growth, MyCertificates, SessionRow } from "../contract.js";
import { applyAssignments } from "../lib/assignments.js";
import { authenticate } from "../lib/auth.js";
import { learnerCourses } from "../lib/course-cards.js";
import { closeExpiredAttempts } from "../lib/exam-closing.js";
import { BADGES, RANKS } from "../lib/gamification.js";
import { holdEnrollment } from "../lib/hold-enrollment.js";
import { conflict, forbidden, parse } from "../lib/http.js";
import { transaction } from "../lib/notify.js";
import { jobPath, personStats } from "../lib/person-progress.js";
import { DEFAULT_PASSING_PERCENT } from "../lib/rules-snapshot.js";
import { timeline } from "../lib/timeline.js";
import { topicsOf } from "../lib/topics.js";
import { upcomingSessions } from "../lib/upcoming-sessions.js";
import {
  attemptRow,
  attemptSelect,
  certificateCards,
  certificateSelect,
  externalCertificate,
  externalCertificateSelect,
  isoOrNull
} from "../lib/views.js";

const startInput = z.object({ courseId: z.string().min(1).max(60) });

/** Cada examen tiene su mínimo. Si dos se repiten igual, el de su examen más reciente. */
function usualPassing(attempts: AttemptRow[]): number {
  const times = new Map<number, number>();
  for (const { passingPercent } of attempts) {
    times.set(passingPercent, (times.get(passingPercent) ?? 0) + 1);
  }
  return [...times].sort((a, b) => b[1] - a[1])[0]?.[0] ?? DEFAULT_PASSING_PERCENT;
}

export async function registerGrowthRoutes(server: FastifyInstance) {
  server.get("/me/growth", async (request): Promise<Growth> => {
    const { userId } = await authenticate(request);
    const prisma = getPrisma();
    const now = new Date();
    await closeExpiredAttempts(now, userId);
    const [{ rank, streak, ...stats }, finished, topics, awards, path] = await Promise.all([
      personStats(userId, now),
      prisma.quizAttempt.findMany({
        where: { userId, preview: false, status: { notIn: ["IN_PROGRESS", "VOIDED"] } },
        orderBy: [{ startedAt: "desc" }, { id: "asc" }],
        take: 100,
        select: attemptSelect
      }),
      topicsOf({ userId }),
      prisma.achievementAward.findMany({
        where: { userId },
        orderBy: { awardedAt: "asc" },
        select: { awardedAt: true, achievement: { select: { slug: true } } }
      }),
      jobPath(userId, now)
    ]);
    const attempts = finished.map(attemptRow);
    return {
      rank,
      ranks: RANKS.map(({ level, name, floor }) => ({ level, name, floor, reached: rank.xp >= floor })),
      streak,
      stats,
      scores: attempts
        .flatMap(({ submittedAt, startedAt, courseTitle, scorePercent, status }) =>
          scorePercent === null
            ? []
            : [{ date: submittedAt ?? startedAt, courseTitle, scorePercent, passed: status === "PASSED" }]
        )
        .sort((a, b) => Date.parse(a.date) - Date.parse(b.date)),
      passingPercent: usualPassing(attempts),
      topics,
      badges: BADGES.map(({ slug, title, description }) => ({
        slug,
        title,
        description,
        earnedAt: isoOrNull(awards.find((award) => award.achievement.slug === slug)?.awardedAt)
      })),
      path,
      timeline: await timeline(userId, attempts)
    };
  });

  server.post("/me/growth/start", async (request): Promise<CourseCard> => {
    const { userId } = await authenticate(request);
    const { courseId } = parse(startInput, request.body);
    const now = new Date();
    const step = (await jobPath(userId, now)).find(
      ({ state, courses }) => (state === "CURRENT" || state === "NEXT") && courses.some((course) => course.id === courseId)
    );
    if (!step) {
      throw forbidden(
        "Aquí puedes empezar los cursos de tu puesto y los del siguiente. Si te interesa otro, pídeselo a tu supervisor."
      );
    }
    await transaction(async (tx) => {
      await holdEnrollment(tx, userId, courseId);
      const current = await tx.enrollment.findUnique({
        where: { userId_courseId: { userId, courseId } },
        select: { status: true }
      });
      if (current?.status === "SUSPENDED") {
        throw conflict("Tienes este curso en pausa. Pregúntale a tu supervisor.", "PAUSED");
      }
      // Lo que alguien adelanta por gusto no lleva plazo: nadie queda fuera de tiempo por querer crecer.
      // Queda a su nombre para no bajarle el cumplimiento. Lo de su puesto se lo pide TSC, aunque él lo abra.
      const ahead = step.state === "NEXT";
      await applyAssignments(tx, [{ userId, courseId, ...(ahead ? { dueDays: null } : {}) }], {
        assignedById: ahead ? userId : null,
        ahead,
        notify: false,
        now
      });
    });
    await closeExpiredAttempts(now, userId);
    const [course] = await learnerCourses(getPrisma(), { userId, courseId, now });
    return course!.card;
  });

  server.get("/me/certificates", async (request): Promise<MyCertificates> => {
    const { userId } = await authenticate(request);
    const prisma = getPrisma();
    const [certificates, external] = await Promise.all([
      prisma.certificate.findMany({
        where: { userId },
        orderBy: [{ issuedAt: "desc" }, { id: "asc" }],
        take: 300,
        select: certificateSelect
      }),
      prisma.externalCertificate.findMany({
        where: { userId },
        orderBy: [{ issuedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
        take: 300,
        select: externalCertificateSelect
      })
    ]);
    return { items: await certificateCards(certificates, new Date()), external: external.map(externalCertificate) };
  });

  server.get("/me/sessions", async (request): Promise<SessionRow[]> => {
    const { userId } = await authenticate(request);
    return upcomingSessions(userId, new Date(), 50);
  });
}
