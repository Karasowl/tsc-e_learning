/** La historia de una persona en TSC, de lo último a lo primero. */
import { getPrisma } from "@tsc-capacita/db";
import type { AttemptRow, Growth } from "../contract.js";
import { listText, percentText, plural } from "./text.js";
import { formatLongDate, localDayKey } from "./time.js";
import { iso } from "./views.js";

type Moment = Growth["timeline"][number];

/** Más de esto ya no se lee en un teléfono. */
const MAX_MOMENTS = 60;

/** `attempts`: sus exámenes ya terminados, que quien llama también usa para otra cosa. */
export async function timeline(userId: string, attempts: AttemptRow[]): Promise<Moment[]> {
  const prisma = getPrisma();
  const latest = { take: MAX_MOMENTS };
  const [assigned, lessons, certificates, sessions, badges, services] = await Promise.all([
    prisma.enrollment.findMany({ where: { userId }, select: { courseId: true } }),
    prisma.lessonProgress.findMany({
      where: { userId, completedAt: { not: null } },
      orderBy: { completedAt: "desc" },
      // Se juntan por día y curso: hacen falta más renglones que momentos.
      take: MAX_MOMENTS * 10,
      select: { completedAt: true, lesson: { select: { title: true, course: { select: { id: true, title: true } } } } }
    }),
    prisma.certificate.findMany({
      where: { userId, status: "ISSUED" },
      orderBy: { issuedAt: "desc" },
      ...latest,
      select: { id: true, issuedAt: true, validUntil: true, course: { select: { title: true } } }
    }),
    prisma.trainingAttendance.findMany({
      where: { userId, attended: true },
      orderBy: { session: { startsAt: "desc" } },
      ...latest,
      select: { session: { select: { title: true, startsAt: true, place: true } } }
    }),
    prisma.achievementAward.findMany({
      where: { userId },
      orderBy: { awardedAt: "desc" },
      ...latest,
      select: { awardedAt: true, achievement: { select: { title: true, description: true } } }
    }),
    prisma.serviceAssignment.findMany({
      where: { userId },
      orderBy: { startedAt: "desc" },
      ...latest,
      select: { startedAt: true, position: true, service: { select: { name: true, client: { select: { name: true } } } } }
    })
  ]);

  const days = new Map<string, { at: Date; courseId: string; courseTitle: string; titles: string[] }>();
  for (const { completedAt, lesson } of lessons) {
    const at = completedAt!;
    const key = `${localDayKey(at)}:${lesson.course.id}`;
    const day = days.get(key) ?? { at, courseId: lesson.course.id, courseTitle: lesson.course.title, titles: [] };
    day.titles.push(lesson.title);
    days.set(key, day);
  }
  // Con su primer examen alguien puede ganar tres o cuatro de golpe.
  const badgeDays = new Map<string, typeof badges>();
  for (const badge of badges) {
    const key = localDayKey(badge.awardedAt);
    badgeDays.set(key, [...(badgeDays.get(key) ?? []), badge]);
  }
  const openCourses = new Set(assigned.map((item) => item.courseId));

  // Al terminar un curso pasan varias cosas en el mismo instante. El orden se respeta en
  // los empates: arriba lo que se ganó y abajo lo que hizo para ganarlo.
  const moments: Moment[] = [
    ...[...badgeDays.values()].map((day) => ({
      date: iso(day[0]!.awardedAt),
      kind: "BADGE" as const,
      title: day.length === 1 ? `Ganaste la insignia "${day[0]!.achievement.title}"` : `Ganaste ${day.length} insignias`,
      detail: day.length === 1 ? day[0]!.achievement.description : `${listText(day.map((item) => item.achievement.title))}.`,
      href: null
    })),
    ...certificates.map((item) => ({
      date: iso(item.issuedAt),
      kind: "CERTIFICATE" as const,
      title: `Obtuviste tu constancia de "${item.course.title}"`,
      detail: item.validUntil && `Con vigencia hasta el ${formatLongDate(item.validUntil)}.`,
      href: `/constancias/${item.id}`
    })),
    ...attempts.slice(0, MAX_MOMENTS).map(examMoment),
    ...[...days.values()].map((day) => ({
      date: iso(day.at),
      kind: "LESSON" as const,
      title: `Terminaste ${day.titles.length === 1 ? `la clase "${day.titles[0]}"` : plural(day.titles.length, "clase", "clases")}`,
      detail: day.courseTitle,
      // Lo que vio en un curso que ya no tiene se recuerda, pero ya no se puede abrir.
      href: openCourses.has(day.courseId) ? `/cursos/${day.courseId}` : null
    })),
    ...sessions.map(({ session }) => ({
      date: iso(session.startsAt),
      kind: "SESSION" as const,
      title: `Asististe a "${session.title}"`,
      detail: session.place,
      href: null
    })),
    ...services.map((item) => ({
      date: iso(item.startedAt),
      kind: "SERVICE" as const,
      title: `Entraste al servicio ${item.service.name}`,
      detail: [item.service.client?.name, item.position].filter(Boolean).join(", ") || null,
      href: null
    }))
  ];
  return moments.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, MAX_MOMENTS);
}

function examMoment(attempt: AttemptRow): Moment {
  const passed = attempt.status === "PASSED";
  const score = attempt.scorePercent === null ? null : `Sacaste ${percentText(attempt.scorePercent)}.`;
  const minimum = score && !passed ? `El mínimo era ${percentText(attempt.passingPercent)}.` : null;
  return {
    date: attempt.submittedAt ?? attempt.startedAt,
    kind: passed ? "EXAM_PASSED" : "EXAM_FAILED",
    title: passed ? `Aprobaste "${attempt.quizTitle}"` : `Presentaste "${attempt.quizTitle}"`,
    // Muchos se llaman "Examen final": sin su curso no se sabe cuál fue.
    detail: [`${attempt.courseTitle}.`, score, minimum].filter(Boolean).join(" "),
    href: `/resultado/${attempt.id}`
  };
}
