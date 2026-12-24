/**
 * Cómo se entrega cada cosa. Cada bloque trae lo que hay que pedir a la base (`...Select`)
 * y la función que lo convierte en lo que dice contract.ts. Todas las rutas usan estas,
 * para que la misma persona, el mismo curso o la misma constancia se vean igual en todos
 * lados.
 *
 *   const rows = await prisma.enrollment.findMany({ where, select: assignmentSelect });
 *   return rows.map((row) => assignmentRow(row, now));
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type {
  AssignmentRow,
  AttemptRow,
  CertificateCard,
  CertificateRow,
  CourseRef,
  ExternalCertificate,
  FileLink,
  PersonRef,
  ReinforcementMethod,
  ReinforcementRow,
  ServiceRef,
  SessionRow
} from "../contract.js";
import { assetLinkSelect, assetUrl, optionalAssetUrl } from "./asset-urls.js";
import { courseAppliesTo } from "./compliance.js";
import { getConfig } from "./config.js";
import { readSnapshot } from "./issue-certificate.js";
import { normalizePassingPercent } from "./rules-snapshot.js";
import { daysUntil } from "./time.js";
import { readTopics } from "./topics.js";
import { isAccredited, isOverdue, PAUSE_TEXT, trainingFactsSelect, trainingStatus } from "./training-status.js";

export const iso = (date: Date): string => date.toISOString();
export const isoOrNull = (date: Date | null | undefined): string | null => date?.toISOString() ?? null;
export const numberOrNull = (value: Prisma.Decimal | number | null | undefined): number | null =>
  value === null || value === undefined ? null : Number(value);

// ---------------------------------------------------------------------------
// Personas, cursos, servicios y archivos
// ---------------------------------------------------------------------------

export const personSelect = {
  id: true,
  displayName: true,
  jobTitle: true,
  jobProfile: { select: { name: true } },
  photoAsset: { select: assetLinkSelect }
} satisfies Prisma.UserSelect;
export type PersonData = Prisma.UserGetPayload<{ select: typeof personSelect }>;

export function personRef(person: PersonData): PersonRef {
  return {
    id: person.id,
    name: person.displayName,
    jobTitle: person.jobProfile?.name ?? person.jobTitle,
    photoUrl: optionalAssetUrl(person.photoAsset)
  };
}

export const personRefOrNull = (person: PersonData | null | undefined): PersonRef | null => (person ? personRef(person) : null);

export const courseSelect = { id: true, title: true, kind: true } satisfies Prisma.CourseSelect;
export const courseRef = (course: CourseRef): CourseRef => ({ id: course.id, title: course.title, kind: course.kind });

export const serviceSelect = {
  id: true,
  name: true,
  client: { select: { id: true, name: true } }
} satisfies Prisma.ServiceSelect;
export type ServiceData = Prisma.ServiceGetPayload<{ select: typeof serviceSelect }>;

export function serviceRef(service: ServiceData): ServiceRef {
  return {
    id: service.id,
    name: service.name,
    clientId: service.client?.id ?? null,
    clientName: service.client?.name ?? null
  };
}
export const serviceRefOrNull = (service: ServiceData | null | undefined): ServiceRef | null =>
  service ? serviceRef(service) : null;

/** Servicios donde trabaja hoy, el más reciente primero. Un comodín puede tener varios. */
export const activeServicesSelect = {
  serviceAssignments: {
    where: { endedAt: null, service: { status: "ACTIVE" } },
    orderBy: { startedAt: "desc" },
    select: { position: true, service: { select: serviceSelect } }
  }
} satisfies Prisma.UserSelect;
type ActiveServices = Prisma.UserGetPayload<{ select: typeof activeServicesSelect }>;

/** Su servicio de hoy. Con `preferredId`, ese si todavía trabaja ahí. */
export function currentService(
  person: ActiveServices,
  preferredId?: string | null
): (ServiceRef & { position: string | null }) | null {
  const found =
    person.serviceAssignments.find((item) => item.service.id === preferredId) ?? person.serviceAssignments[0] ?? null;
  return found ? { ...serviceRef(found.service), position: found.position } : null;
}

/** Lo mismo, sin su puesto ahí. */
function currentServiceRef(person: ActiveServices, preferredId?: string | null): ServiceRef | null {
  const service = currentService(person, preferredId);
  return service && { id: service.id, name: service.name, clientId: service.clientId, clientName: service.clientName };
}

export const fileSelect = {
  ...assetLinkSelect,
  title: true,
  mimeType: true,
  sizeBytes: true
} satisfies Prisma.AssetSelect;
export type FileData = Prisma.AssetGetPayload<{ select: typeof fileSelect }>;

export function fileLink(asset: FileData): FileLink {
  return {
    id: asset.id,
    title: asset.title,
    url: assetUrl(asset),
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes === null ? null : Number(asset.sizeBytes)
  };
}
export const fileLinkOrNull = (asset: FileData | null | undefined): FileLink | null => (asset ? fileLink(asset) : null);

// ---------------------------------------------------------------------------
// Asignaciones e intentos
// ---------------------------------------------------------------------------

export const assignmentSelect = {
  ...trainingFactsSelect,
  id: true,
  enrolledAt: true,
  dueDays: true,
  completedAt: true,
  lastScorePercent: true,
  scorePercent: true,
  cycle: true,
  pauseReason: true,
  serviceId: true,
  user: {
    select: {
      ...personSelect,
      employeeCode: true,
      jobProfile: { select: { name: true, courses: { select: { courseId: true } } } },
      serviceAssignments: {
        ...activeServicesSelect.serviceAssignments,
        select: {
          position: true,
          service: { select: { ...serviceSelect, courses: { select: { courseId: true, positions: true } } } }
        }
      }
    }
  },
  course: { select: { ...courseSelect, requiresSession: true, status: true, audience: true } }
} satisfies Prisma.EnrollmentSelect;
export type AssignmentData = Prisma.EnrollmentGetPayload<{ select: typeof assignmentSelect }>;

/** Lo mismo que decide `requiredCourses` al poner a alguien al día. Un curso sin publicar no se asigna solo. */
function requiredText({ user, course }: AssignmentData): string | null {
  if (course.status !== "PUBLISHED") {
    return null;
  }
  const job = user.jobProfile;
  const asking = user.serviceAssignments.find(({ position, service }) =>
    service.courses.some((item) => item.courseId === course.id && courseAppliesTo(item.positions, position ?? job?.name))
  );
  if (asking) {
    return `Lo pide su servicio, ${asking.service.name}.`;
  }
  if (job?.courses.some((item) => item.courseId === course.id)) {
    return `Lo pide su puesto, ${job.name}.`;
  }
  return course.audience === "EVERYONE" ? "Es para toda la empresa." : null;
}

export function assignmentRow(row: AssignmentData, now: Date): AssignmentRow {
  return {
    id: row.id,
    person: { ...personRef(row.user), employeeCode: row.user.employeeCode },
    course: courseRef(row.course),
    service: currentServiceRef(row.user, row.serviceId),
    status: trainingStatus(row, now),
    overdue: isOverdue(row, now),
    accredited: isAccredited(row, now),
    progressPercent: Number(row.progressPercent),
    lastScorePercent: numberOrNull(row.lastScorePercent),
    scorePercent: numberOrNull(row.scorePercent),
    assignedAt: iso(row.enrolledAt),
    dueAt: isoOrNull(row.expiresAt),
    dueDays: row.dueDays,
    trainedAt: isoOrNull(row.trainedAt),
    completedAt: isoOrNull(row.completedAt),
    accreditedUntil: isoOrNull(row.accreditedUntil),
    cycle: row.cycle,
    lastActivityAt: isoOrNull(row.lastActivityAt),
    pauseText: row.pauseReason && PAUSE_TEXT[row.pauseReason],
    requiredText: requiredText(row)
  };
}

export const attemptSelect = {
  id: true,
  quizId: true,
  status: true,
  cycle: true,
  startedAt: true,
  submittedAt: true,
  scorePercent: true,
  passingPercent: true,
  timedOut: true,
  leftCount: true,
  topicScores: true,
  quiz: {
    select: { title: true, passingScorePercent: true, courseId: true, course: { select: { title: true } } }
  }
} satisfies Prisma.QuizAttemptSelect;
export type AttemptData = Prisma.QuizAttemptGetPayload<{ select: typeof attemptSelect }>;

/** Los intentos de antes traían dos estados más: entregado sin calificar y vencido. */
export function attemptStatus(
  attempt: Pick<AttemptData, "status" | "scorePercent">,
  passingPercent: number
): AttemptRow["status"] {
  switch (attempt.status) {
    case "SUBMITTED":
      return Number(attempt.scorePercent ?? 0) >= passingPercent ? "PASSED" : "FAILED";
    case "EXPIRED":
      return "FAILED";
    default:
      return attempt.status;
  }
}

export function attemptRow(attempt: AttemptData): AttemptRow {
  const passingPercent = numberOrNull(attempt.passingPercent) ?? normalizePassingPercent(numberOrNull(attempt.quiz.passingScorePercent));
  return {
    id: attempt.id,
    quizId: attempt.quizId,
    quizTitle: attempt.quiz.title,
    courseId: attempt.quiz.courseId,
    courseTitle: attempt.quiz.course.title,
    cycle: attempt.cycle,
    status: attemptStatus(attempt, passingPercent),
    scorePercent: numberOrNull(attempt.scorePercent),
    passingPercent,
    startedAt: iso(attempt.startedAt),
    submittedAt: isoOrNull(attempt.submittedAt),
    timedOut: attempt.timedOut || attempt.status === "EXPIRED",
    leftCount: attempt.leftCount,
    topics: readTopics(attempt.topicScores)
  };
}

// ---------------------------------------------------------------------------
// Refuerzos
// ---------------------------------------------------------------------------

export const reinforcementSelect = {
  id: true,
  status: true,
  userId: true,
  quizId: true,
  cycle: true,
  attemptId: true,
  topics: true,
  scheduledFor: true,
  createdAt: true,
  resolvedAt: true,
  method: true,
  notes: true,
  user: { select: { ...personSelect, ...activeServicesSelect, employeeCode: true, phone: true } },
  course: { select: courseSelect },
  quiz: { select: { id: true, title: true, passingScorePercent: true } },
  attempt: { select: { scorePercent: true, passingPercent: true } },
  assignee: { select: personSelect },
  resolvedBy: { select: { displayName: true } }
} satisfies Prisma.ReinforcementSelect;
export type ReinforcementData = Prisma.ReinforcementGetPayload<{ select: typeof reinforcementSelect }>;

/** Convierte una página de refuerzos. Cuenta de una vez los intentos de todos. */
export async function reinforcementRows(rows: ReinforcementData[], now: Date): Promise<ReinforcementRow[]> {
  const counts =
    rows.length === 0
      ? []
      : await getPrisma().quizAttempt.groupBy({
          by: ["userId", "quizId", "cycle"],
          where: {
            preview: false,
            status: { notIn: ["VOIDED", "IN_PROGRESS"] },
            userId: { in: [...new Set(rows.map((row) => row.userId))] },
            quizId: { in: [...new Set(rows.map((row) => row.quizId))] }
          },
          _count: { _all: true }
        });
  const attempts = new Map(counts.map((item) => [`${item.userId}:${item.quizId}:${item.cycle}`, item._count._all]));

  return rows.map((row) => {
    return {
      id: row.id,
      status: row.status,
      person: { ...personRef(row.user), employeeCode: row.user.employeeCode, phone: row.user.phone },
      service: currentServiceRef(row.user),
      course: courseRef(row.course),
      quiz: { id: row.quiz.id, title: row.quiz.title },
      attemptId: row.attemptId,
      scorePercent: numberOrNull(row.attempt?.scorePercent),
      passingPercent:
        numberOrNull(row.attempt?.passingPercent) ?? normalizePassingPercent(numberOrNull(row.quiz.passingScorePercent)),
      topics: readTopics(row.topics),
      assignee: personRefOrNull(row.assignee),
      scheduledFor: isoOrNull(row.scheduledFor),
      createdAt: iso(row.createdAt),
      daysOpen: Math.max(0, daysUntil(row.resolvedAt ?? now, row.createdAt)),
      attempts: attempts.get(`${row.userId}:${row.quizId}:${row.cycle}`) ?? 0,
      resolvedAt: isoOrNull(row.resolvedAt),
      resolvedByName: row.resolvedBy?.displayName ?? null,
      method: row.method as ReinforcementMethod | null,
      notes: row.notes
    };
  });
}

// ---------------------------------------------------------------------------
// Constancias
// ---------------------------------------------------------------------------

export const certificateSelect = {
  id: true,
  userId: true,
  courseId: true,
  status: true,
  folio: true,
  verificationCode: true,
  issuedAt: true,
  revokedAt: true,
  revokeReason: true,
  cycle: true,
  scorePercent: true,
  validUntil: true,
  snapshot: true,
  seal: true,
  issuedById: true,
  printedAt: true,
  signedAt: true,
  deliveredAt: true,
  deliveryNote: true,
  clientSharedAt: true,
  user: { select: { ...personSelect, ...activeServicesSelect, employeeCode: true } },
  course: { select: courseSelect }
} satisfies Prisma.CertificateSelect;
export type CertificateData = Prisma.CertificateGetPayload<{ select: typeof certificateSelect }>;

/** Dirección pública para comprobar una constancia, la que lleva el código QR. */
export function verifyUrl(verificationCode: string): string {
  return `${getConfig().webPublicUrl.replace(/\/+$/, "")}/verificar/${encodeURIComponent(verificationCode)}`;
}

function toCard(row: CertificateData, now: Date, latest: Map<string, string>): CertificateCard {
  const snapshot = readSnapshot(row.snapshot);
  return {
    id: row.id,
    status: row.status,
    revokeReason: row.status === "REVOKED" ? row.revokeReason : null,
    folio: row.folio,
    verificationCode: row.verificationCode,
    verifyUrl: verifyUrl(row.verificationCode),
    personName: snapshot?.personName ?? row.user.displayName,
    course: { ...courseRef(row.course), title: snapshot?.courseTitle ?? row.course.title },
    issuedAt: iso(row.issuedAt),
    validUntil: isoOrNull(row.validUntil),
    daysLeft: row.validUntil ? daysUntil(row.validUntil, now) : null,
    hours: snapshot?.hours ?? null,
    topics: snapshot?.topics ?? [],
    scorePercent: numberOrNull(row.scorePercent) ?? snapshot?.scorePercent ?? null,
    signatories: (snapshot?.signatories ?? []).map(({ name, jobTitle }) => ({ name, jobTitle })),
    current: latest.get(`${row.userId}:${row.courseId}`) === row.id
  };
}

/** La más reciente de cada persona en cada curso, esté vigente o revocada. */
async function latestIds(rows: CertificateData[]): Promise<Map<string, string>> {
  if (rows.length === 0) {
    return new Map();
  }
  const latest = await getPrisma().certificate.findMany({
    where: {
      userId: { in: [...new Set(rows.map((row) => row.userId))] },
      courseId: { in: [...new Set(rows.map((row) => row.courseId))] }
    },
    orderBy: [{ cycle: "desc" }, { issuedAt: "desc" }],
    distinct: ["userId", "courseId"],
    select: { id: true, userId: true, courseId: true }
  });
  return new Map(latest.map((item) => [`${item.userId}:${item.courseId}`, item.id]));
}

/** Como las ve su dueño. */
export async function certificateCards(rows: CertificateData[], now: Date): Promise<CertificateCard[]> {
  const latest = await latestIds(rows);
  return rows.map((row) => toCard(row, now, latest));
}

/** El último paso que dio el papel. */
export const certificateStage = (row: Pick<CertificateData, "printedAt" | "signedAt" | "deliveredAt">): CertificateRow["stage"] =>
  row.deliveredAt ? "DELIVERED" : row.signedAt ? "SIGNED" : row.printedAt ? "PRINTED" : "ISSUED";

/** Como las ve TSC: con la persona, el servicio y en qué va el papel. */
export async function certificateRows(rows: CertificateData[], now: Date): Promise<CertificateRow[]> {
  const issuerIds = [...new Set(rows.flatMap((row) => (row.issuedById ? [row.issuedById] : [])))];
  const [latest, issuers] = await Promise.all([
    latestIds(rows),
    issuerIds.length === 0
      ? []
      : getPrisma().user.findMany({ where: { id: { in: issuerIds } }, select: { id: true, displayName: true } })
  ]);
  const issuerName = new Map(issuers.map((issuer) => [issuer.id, issuer.displayName]));
  return rows.map((row) => {
    return {
      ...toCard(row, now, latest),
      person: { ...personRef(row.user), employeeCode: row.user.employeeCode },
      service: currentServiceRef(row.user),
      stage: certificateStage(row),
      printedAt: isoOrNull(row.printedAt),
      signedAt: isoOrNull(row.signedAt),
      deliveredAt: isoOrNull(row.deliveredAt),
      deliveryNote: row.deliveryNote,
      clientSharedAt: isoOrNull(row.clientSharedAt),
      revokedAt: isoOrNull(row.revokedAt),
      issuedByName: row.issuedById ? (issuerName.get(row.issuedById) ?? null) : null
    };
  });
}

export const externalCertificateSelect = {
  id: true,
  title: true,
  issuer: true,
  issuedAt: true,
  validUntil: true,
  asset: { select: fileSelect }
} satisfies Prisma.ExternalCertificateSelect;

export function externalCertificate(
  row: Prisma.ExternalCertificateGetPayload<{ select: typeof externalCertificateSelect }>
): ExternalCertificate {
  return {
    id: row.id,
    title: row.title,
    issuer: row.issuer,
    issuedAt: isoOrNull(row.issuedAt),
    validUntil: isoOrNull(row.validUntil),
    file: fileLinkOrNull(row.asset)
  };
}

// ---------------------------------------------------------------------------
// Capacitación en sitio
// ---------------------------------------------------------------------------

export const sessionSelect = {
  id: true,
  title: true,
  place: true,
  meetingUrl: true,
  startsAt: true,
  durationMin: true,
  capacity: true,
  topics: true,
  status: true,
  course: { select: courseSelect },
  service: { select: serviceSelect },
  instructor: { select: personSelect },
  attendances: { select: { attended: true } }
} satisfies Prisma.TrainingSessionSelect;

export function sessionRow(row: Prisma.TrainingSessionGetPayload<{ select: typeof sessionSelect }>): SessionRow {
  return {
    id: row.id,
    title: row.title,
    course: row.course ? courseRef(row.course) : null,
    service: serviceRefOrNull(row.service),
    instructor: personRefOrNull(row.instructor),
    place: row.place,
    meetingUrl: row.meetingUrl,
    startsAt: iso(row.startsAt),
    durationMin: row.durationMin,
    capacity: row.capacity,
    topics: row.topics,
    status: row.status,
    people: row.attendances.length,
    attended: row.attendances.filter((item) => item.attended === true).length
  };
}
