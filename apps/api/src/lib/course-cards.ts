/**
 * Los cursos de una persona como los ve ella: en qué va, qué le falta y qué sigue. El
 * inicio, la lista y la ficha salen de aquí, para que nunca digan cosas distintas.
 *
 * El número de consultas es fijo, no crece con los cursos. Antes de llamar,
 * `closeExpiredAttempts(now, userId)`, o un examen ya vencido se vería abierto.
 */
import type { Prisma } from "@prisma/client";
import type { CourseCard, ExamCard } from "../contract.js";
import { assetLinkSelect, optionalAssetUrl } from "./asset-urls.js";
import { LESSON_ORDER, toMinutes } from "./course-lessons.js";
import { courseLocks, examCards } from "./learner-state.js";
import { nextStep, previewStep, type Step } from "./next-step.js";
import type { Db } from "./notify.js";
import { getSettings } from "./settings.js";
import { daysUntil, startOfLocalDay } from "./time.js";
import { isOverdue, trainingFactsSelect, trainingStatus } from "./training-status.js";
import { courseRef, courseSelect, isoOrNull, numberOrNull } from "./views.js";

/** El curso caduca y ya venció, o le faltan `days` días o menos. */
export function canRenew(
  facts: { status: string; accreditedUntil: Date | null; published: boolean },
  days: number,
  now: Date
): boolean {
  return (
    facts.published &&
    facts.status === "COMPLETED" &&
    facts.accreditedUntil !== null &&
    daysUntil(facts.accreditedUntil, now) <= days
  );
}

/** Lo acreditó alguna vez, aunque ya haya vencido. Con eso basta para abrir otro curso que lo pida. */
export const EVER_ACCREDITED = {
  OR: [{ accreditedAt: { not: null } }, { status: "COMPLETED" }]
} satisfies Prisma.EnrollmentWhereInput;

const cardSelect = (userId: string) =>
  ({
    ...courseSelect,
    excerpt: true,
    status: true,
    durationSec: true,
    thumbnailAsset: { select: assetLinkSelect },
    teacher: { select: { displayName: true } },
    lessons: {
      orderBy: LESSON_ORDER,
      select: {
        id: true,
        durationSec: true,
        progress: { where: { userId, completedAt: { not: null } }, select: { id: true } }
      }
    },
    enrollments: {
      where: { userId },
      select: { ...trainingFactsSelect, scorePercent: true, serviceId: true, cycle: true }
    }
  }) satisfies Prisma.CourseSelect;
type CourseData = Prisma.CourseGetPayload<{ select: ReturnType<typeof cardSelect> }>;

const pendingSelect = {
  courseId: true,
  cycle: true,
  topics: true,
  scheduledFor: true,
  createdAt: true,
  assignee: { select: { displayName: true } }
} satisfies Prisma.ReinforcementSelect;

export type LearnerCourse = {
  card: CourseCard;
  /** Lo mismo que `card.next`, con la razón. */
  step: Step;
  exams: ExamCard[];
  /** Refuerzos que espera en esta vuelta, del más viejo al más nuevo. */
  reinforcements: Array<Prisma.ReinforcementGetPayload<{ select: typeof pendingSelect }>>;
  /** Null: vista previa. */
  enrollment: CourseData["enrollments"][number] | null;
  /** Días que le quedan a su acreditación. Null si no tiene o no caduca. */
  accreditedDaysLeft: number | null;
  canRenew: boolean;
};

/** Lo que no le aplica a quien solo revisa el curso. */
const NOT_ENROLLED = {
  status: "NOT_STARTED",
  locked: false,
  lockReason: null,
  overdue: false,
  progressPercent: 0,
  lessonsDone: 0,
  dueAt: null,
  daysLeft: null,
  accreditedUntil: null,
  scorePercent: null,
  serviceName: null,
  certificateId: null
} as const;

/** Lo archivado sale de su lista, salvo lo que acreditó o el examen que está presentando. */
const listed = (userId: string): Prisma.CourseWhereInput => ({
  enrollments: { some: { userId } },
  OR: [
    { status: { not: "ARCHIVED" } },
    { enrollments: { some: { userId, ...EVER_ACCREDITED } } },
    { quizzes: { some: { attempts: { some: { userId, status: "IN_PROGRESS" } } } } }
  ]
});

/**
 * Todos los cursos asignados a la persona o, con `courseId`, solo ese. Si no lo tiene
 * asignado sale como vista previa: quien llama ya comprobó que es del personal.
 */
export async function learnerCourses(
  client: Db,
  input: { userId: string; courseId?: string; now: Date }
): Promise<LearnerCourse[]> {
  const { userId, courseId, now } = input;
  const courses = await client.course.findMany({
    where: courseId === undefined ? listed(userId) : { id: courseId },
    orderBy: [{ title: "asc" }, { id: "asc" }],
    select: cardSelect(userId)
  });
  const courseIds = courses.map((course) => course.id);
  const mine = { userId, courseId: { in: courseIds } };
  const [settings, locks, exams, certificates, services, reinforcements, sessions] = await Promise.all([
    getSettings(),
    courseLocks(client, { userId, courseIds }),
    examCards(client, { userId, courseIds, preview: courses.some((course) => course.enrollments.length === 0) }),
    client.certificate.findMany({
      where: mine,
      orderBy: [{ cycle: "desc" }, { issuedAt: "desc" }],
      distinct: ["courseId"],
      select: { id: true, courseId: true, status: true }
    }),
    client.service.findMany({
      where: { id: { in: courses.flatMap((course) => course.enrollments[0]?.serviceId ?? []) } },
      select: { id: true, name: true }
    }),
    client.reinforcement.findMany({
      where: { ...mine, status: "PENDING" },
      orderBy: { createdAt: "asc" },
      select: pendingSelect
    }),
    client.trainingSession.findMany({
      where: {
        status: "SCHEDULED",
        startsAt: { gte: startOfLocalDay(now) },
        courseId: { in: courseIds },
        attendances: { some: { userId } }
      },
      orderBy: { startsAt: "asc" },
      distinct: ["courseId"],
      select: { courseId: true, startsAt: true }
    })
  ]);
  const missing = await missingCourses(client, userId, courseIds.filter((id) => locks.get(id)!.locked));

  return courses.map((course): LearnerCourse => {
    const enrollment = course.enrollments[0] ?? null;
    const facts = {
      courseId: course.id,
      lessons: course.lessons.map((lesson) => ({ id: lesson.id, done: lesson.progress.length > 0 })),
      exams: exams.get(course.id)!
    };
    const card = {
      ...courseRef(course),
      excerpt: course.excerpt,
      coverUrl: optionalAssetUrl(course.thumbnailAsset),
      lessonsTotal: facts.lessons.length,
      exams: facts.exams.length,
      minutes: toMinutes(course.durationSec || course.lessons.reduce((sum, lesson) => sum + (lesson.durationSec ?? 0), 0)),
      instructorName: course.teacher?.displayName ?? null
    };
    if (!enrollment) {
      const step = previewStep(facts);
      return {
        card: { ...card, ...NOT_ENROLLED, next: toNext(step) },
        step,
        exams: facts.exams,
        reinforcements: [],
        enrollment,
        accreditedDaysLeft: null,
        canRenew: false
      };
    }

    const published = course.status === "PUBLISHED";
    const status = trainingStatus(enrollment, now);
    const overdue = isOverdue(enrollment, now);
    // Acreditado o en pausa ya no corre un plazo ni importa qué curso pedía antes.
    const working = enrollment.status === "ACTIVE" || enrollment.status === "EXPIRED";
    const dueAt = working ? enrollment.expiresAt : null;
    const daysLeft = dueAt && daysUntil(dueAt, now);
    const required = working ? missing.filter((item) => item.courseId === course.id) : [];
    const first = required.find((item) => item.assigned) ?? required[0] ?? null;
    // Lo que no tiene asignado no lo puede empezar por su cuenta: se le dice a quién acudir.
    const ask = first?.assigned ? "" : ` Pídele a tu supervisor que te ${required.length > 1 ? "los" : "lo"} asigne.`;
    const lockReason = first && `${locks.get(course.id)!.lockReason!}${ask}`;
    const pending = reinforcements.filter((item) => item.courseId === course.id && item.cycle === enrollment.cycle);
    const certificate = certificates.find((item) => item.courseId === course.id);
    const certificateId = certificate?.status === "ISSUED" ? certificate.id : null;
    const renewable = canRenew({ ...enrollment, published }, settings.certificates.expiringDays, now);
    const step = nextStep({
      ...facts,
      status,
      published,
      overdue,
      dueAt,
      daysLeft,
      accreditedUntil: enrollment.accreditedUntil,
      missing: first && { ...first, reason: lockReason! },
      session:
        enrollment.course.requiresSession && enrollment.trainedAt === null
          ? { startsAt: sessions.find((item) => item.courseId === course.id)?.startsAt ?? null }
          : null,
      reinforcement: pending[0]
        ? { assigneeName: pending[0].assignee?.displayName ?? null, scheduledFor: pending[0].scheduledFor }
        : null,
      canRenew: renewable,
      certificateId
    });
    return {
      card: {
        ...card,
        status,
        locked: first !== null,
        lockReason,
        overdue,
        progressPercent: Number(enrollment.progressPercent),
        lessonsDone: facts.lessons.filter((lesson) => lesson.done).length,
        dueAt: isoOrNull(dueAt),
        daysLeft,
        accreditedUntil: isoOrNull(enrollment.accreditedUntil),
        scorePercent: numberOrNull(enrollment.scorePercent),
        serviceName: services.find((service) => service.id === enrollment.serviceId)?.name ?? null,
        certificateId,
        next: toNext(step)
      },
      step,
      exams: facts.exams,
      reinforcements: pending,
      enrollment,
      accreditedDaysLeft: enrollment.accreditedUntil && daysUntil(enrollment.accreditedUntil, now),
      canRenew: renewable
    };
  });
}

const toNext = ({ kind, label, href }: Step): CourseCard["next"] => ({ kind, label, href });

/** De cada curso cerrado, los que la persona nunca ha acreditado y tiene que terminar antes. */
async function missingCourses(
  client: Db,
  userId: string,
  courseIds: string[]
): Promise<Array<{ courseId: string; id: string; title: string; assigned: boolean }>> {
  if (courseIds.length === 0) {
    return [];
  }
  const rows = await client.coursePrerequisite.findMany({
    where: {
      courseId: { in: courseIds },
      requires: { enrollments: { none: { userId, ...EVER_ACCREDITED } } }
    },
    orderBy: { createdAt: "asc" },
    select: {
      courseId: true,
      requires: { select: { id: true, title: true, enrollments: { where: { userId }, select: { id: true } } } }
    }
  });
  return rows.map(({ courseId, requires }) => ({
    courseId,
    id: requires.id,
    title: requires.title,
    assigned: requires.enrollments.length > 0
  }));
}
