/**
 * Cómo va creciendo una persona: puntos, cursos, horas, calificación y la ruta de
 * puestos. Lo ve ella en Crecimiento y TSC en su expediente, con los mismos números.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { Growth, RankInfo } from "../contract.js";
import { visibleStreak } from "./gating.js";
import { rankInfo, totalXp } from "./gamification.js";
import { readSnapshot } from "./issue-certificate.js";
import { accreditedWhere } from "./training-status.js";
import { courseRef, courseSelect } from "./views.js";

const oneDecimal = (value: number) => Math.floor(value * 10 + 1e-9) / 10;

/**
 * Calificación promedio de un grupo de asignaciones: la de acreditación o, si todavía no
 * acredita, la de su último intento. Null si nadie ha presentado examen.
 */
export async function averageScore(where: Prisma.EnrollmentWhereInput): Promise<number | null> {
  return (await scoreSums(null, where)).get("") ?? null;
}

/** Lo mismo, por curso o por persona. Quien no tiene calificaciones no aparece. */
export function averageScoreBy(field: "courseId" | "userId", where: Prisma.EnrollmentWhereInput): Promise<Map<string, number>> {
  return scoreSums(field, where);
}

async function scoreSums(field: "courseId" | "userId" | null, where: Prisma.EnrollmentWhereInput): Promise<Map<string, number>> {
  const prisma = getPrisma();
  const group = (extra: Prisma.EnrollmentWhereInput) =>
    prisma.enrollment.groupBy({
      // Sin agrupar por nada, un campo que vale lo mismo en todas: se suman después.
      by: [field ?? "courseId"],
      where: { AND: [{ status: { not: "SUSPENDED" } }, where, extra] },
      _sum: { scorePercent: true, lastScorePercent: true },
      _count: { _all: true }
    });
  const [accredited, trying] = await Promise.all([
    group({ scorePercent: { not: null } }),
    group({ scorePercent: null, lastScorePercent: { not: null } })
  ]);
  const totals = new Map<string, { sum: number; count: number }>();
  const add = (key: string, sum: number, count: number) => {
    const current = totals.get(key) ?? { sum: 0, count: 0 };
    totals.set(key, { sum: current.sum + sum, count: current.count + count });
  };
  for (const row of accredited) {
    add(field ? row[field] : "", Number(row._sum.scorePercent ?? 0), row._count._all);
  }
  for (const row of trying) {
    add(field ? row[field] : "", Number(row._sum.lastScorePercent ?? 0), row._count._all);
  }
  return new Map([...totals].map(([key, { sum, count }]) => [key, oneDecimal(sum / count)]));
}

export type PersonStats = {
  rank: RankInfo;
  streak: { days: number; activeToday: boolean };
  /** Cursos vigentes. */
  accredited: number;
  /** Horas de capacitación que respaldan sus constancias vigentes o de antes, sin repetir curso. */
  hours: number;
  averageScore: number | null;
  examsPassed: number;
};

export async function personStats(userId: string, now: Date): Promise<PersonStats> {
  const prisma = getPrisma();
  const [person, xp, accredited, certificates, score, exams] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { currentStreak: true, lastActiveDate: true } }),
    totalXp(prisma, userId),
    prisma.enrollment.count({ where: { userId, ...accreditedWhere(now) } }),
    prisma.certificate.findMany({
      where: { userId, status: "ISSUED" },
      orderBy: { issuedAt: "desc" },
      distinct: ["courseId"],
      select: { snapshot: true }
    }),
    averageScore({ userId }),
    prisma.quizAttempt.findMany({ where: { userId, status: "PASSED", preview: false }, distinct: ["quizId"], select: { id: true } })
  ]);
  return {
    rank: rankInfo(xp),
    streak: visibleStreak({ ...person, now }),
    accredited,
    hours: certificates.reduce((sum, item) => sum + (readSnapshot(item.snapshot)?.hours ?? 0), 0),
    averageScore: score,
    examsPassed: exams.length
  };
}

/**
 * Ruta de puestos, del primero al último, con lo que cada uno pide y lo que la persona ya
 * tiene. El siguiente es el primero con nivel más alto que el suyo. Vacía si TSC no ha
 * definido puestos.
 */
export async function jobPath(userId: string, now: Date): Promise<Growth["path"]> {
  const prisma = getPrisma();
  const [person, profiles, enrollments] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { jobProfile: { select: { id: true, level: true } } } }),
    prisma.jobProfile.findMany({
      where: { active: true },
      orderBy: [{ level: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        description: true,
        level: true,
        courses: {
          where: { course: { status: "PUBLISHED" } },
          orderBy: { createdAt: "asc" },
          select: { course: { select: courseSelect } }
        }
      }
    }),
    prisma.enrollment.findMany({ where: { userId }, select: { courseId: true, status: true } })
  ]);
  const accredited = new Set(
    (await prisma.enrollment.findMany({ where: { userId, ...accreditedWhere(now) }, select: { courseId: true } })).map(
      (item) => item.courseId
    )
  );
  const assigned = new Set(enrollments.filter((item) => item.status !== "SUSPENDED").map((item) => item.courseId));
  const current = person.jobProfile;
  const nextId = profiles.find((profile) => profile.level > (current?.level ?? -Infinity))?.id ?? null;

  return profiles.map((profile) => {
    const courses = profile.courses.map(({ course }) => ({
      ...courseRef(course),
      accredited: accredited.has(course.id),
      assigned: assigned.has(course.id)
    }));
    return {
      id: profile.id,
      name: profile.name,
      description: profile.description,
      state:
        profile.id === current?.id
          ? "CURRENT"
          : profile.id === nextId
            ? "NEXT"
            : current && profile.level <= current.level
              ? "DONE"
              : "LATER",
      done: courses.filter((course) => course.accredited).length,
      total: courses.length,
      courses
    };
  });
}
