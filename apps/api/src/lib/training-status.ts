/**
 * En qué va una persona con un curso asignado. Un solo lugar para calcularlo y para
 * filtrarlo en la base: la función y su `where` tienen que decir siempre lo mismo
 * (training-status.test.ts lo comprueba contra la base).
 */
import type { EnrollmentStatus, PauseReason, Prisma } from "@prisma/client";

export const TRAINING_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "WAITING_SESSION",
  "REINFORCEMENT",
  "OVERDUE",
  "COMPLETED",
  "EXPIRED",
  "SUSPENDED"
] as const;

/**
 * NOT_STARTED      sin empezar
 * IN_PROGRESS      en curso
 * WAITING_SESSION  espera la capacitación en sitio para poder presentar el examen
 * REINFORCEMENT    reprobó y espera refuerzo
 * OVERDUE          se le pasó el plazo sin acreditar
 * COMPLETED        acreditado
 * EXPIRED          acreditó, pero ya venció y hay que renovar
 * SUSPENDED        en pausa: no cuenta para nada
 */
export type TrainingStatus = (typeof TRAINING_STATUSES)[number];

export const TRAINING_STATUS_LABEL: Record<TrainingStatus, string> = {
  NOT_STARTED: "Sin empezar",
  IN_PROGRESS: "En curso",
  WAITING_SESSION: "Espera capacitación en sitio",
  REINFORCEMENT: "Por reforzar",
  OVERDUE: "Fuera de plazo",
  COMPLETED: "Acreditado",
  EXPIRED: "Vencida",
  SUSPENDED: "En pausa"
};

export const PAUSE_TEXT: Record<PauseReason, string> = {
  MANUAL: "Alguien de TSC lo puso en pausa.",
  LEFT_SERVICE: "Ya no trabaja en el servicio que lo pedía.",
  COURSE_ARCHIVED: "El curso está archivado."
};

export type TrainingFacts = {
  status: EnrollmentStatus;
  progressPercent: Prisma.Decimal | number;
  expiresAt: Date | null;
  trainedAt: Date | null;
  reinforcementPending: boolean;
  lastActivityAt: Date | null;
  accreditedAt: Date | null;
  accreditedUntil: Date | null;
  course: { requiresSession: boolean };
};

/** Lo que hay que pedir a la base para poder calcular el estado. */
export const trainingFactsSelect = {
  status: true,
  progressPercent: true,
  expiresAt: true,
  trainedAt: true,
  reinforcementPending: true,
  lastActivityAt: true,
  accreditedAt: true,
  accreditedUntil: true,
  course: { select: { requiresSession: true } }
} satisfies Prisma.EnrollmentSelect;

/** Se le pasó la fecha límite sin haber acreditado. */
export function isOverdue(facts: Pick<TrainingFacts, "status" | "expiresAt">, now: Date): boolean {
  return facts.status === "EXPIRED" || (facts.status === "ACTIVE" && facts.expiresAt !== null && facts.expiresAt < now);
}

export function trainingStatus(facts: TrainingFacts, now: Date): TrainingStatus {
  if (facts.status === "SUSPENDED") {
    return "SUSPENDED";
  }
  if (facts.status === "COMPLETED") {
    return facts.accreditedUntil !== null && facts.accreditedUntil < now ? "EXPIRED" : "COMPLETED";
  }
  if (facts.reinforcementPending) {
    return "REINFORCEMENT";
  }
  if (isOverdue(facts, now)) {
    return "OVERDUE";
  }
  if (facts.course.requiresSession && facts.trainedAt === null) {
    return "WAITING_SESSION";
  }
  return Number(facts.progressPercent) === 0 && facts.lastActivityAt === null ? "NOT_STARTED" : "IN_PROGRESS";
}

const notOverdue = (now: Date): Prisma.EnrollmentWhereInput => ({
  status: "ACTIVE",
  reinforcementPending: false,
  OR: [{ expiresAt: null }, { expiresAt: { gte: now } }]
});
const notWaiting: Prisma.EnrollmentWhereInput = {
  OR: [{ course: { requiresSession: false } }, { trainedAt: { not: null } }]
};
const untouched: Prisma.EnrollmentWhereInput = { progressPercent: 0, lastActivityAt: null };

/** El mismo cálculo de trainingStatus, como filtro. */
export function trainingStatusWhere(status: TrainingStatus, now: Date): Prisma.EnrollmentWhereInput {
  switch (status) {
    case "SUSPENDED":
      return { status: "SUSPENDED" };
    case "COMPLETED":
      return { status: "COMPLETED", OR: [{ accreditedUntil: null }, { accreditedUntil: { gte: now } }] };
    case "EXPIRED":
      return { status: "COMPLETED", accreditedUntil: { lt: now } };
    case "REINFORCEMENT":
      return { status: { in: ["ACTIVE", "EXPIRED"] }, reinforcementPending: true };
    case "OVERDUE":
      return {
        reinforcementPending: false,
        OR: [{ status: "EXPIRED" }, { status: "ACTIVE", expiresAt: { lt: now } }]
      };
    case "WAITING_SESSION":
      return { AND: [notOverdue(now), { course: { requiresSession: true }, trainedAt: null }] };
    case "NOT_STARTED":
      return { AND: [notOverdue(now), notWaiting, untouched] };
    case "IN_PROGRESS":
      return { AND: [notOverdue(now), notWaiting, { NOT: untouched }] };
  }
}

/**
 * Tiene al día ese curso. Al renovar, la persona sigue acreditada con la vuelta
 * anterior hasta que venza, aunque su asignación ya esté abierta otra vez.
 */
export function isAccredited(
  facts: Pick<TrainingFacts, "status" | "accreditedAt" | "accreditedUntil">,
  now: Date
): boolean {
  if (facts.status === "SUSPENDED") {
    return false;
  }
  const everAccredited = facts.accreditedAt !== null || facts.status === "COMPLETED";
  return everAccredited && (facts.accreditedUntil === null || facts.accreditedUntil >= now);
}

export function accreditedWhere(now: Date): Prisma.EnrollmentWhereInput {
  return {
    status: { not: "SUSPENDED" },
    AND: [
      { OR: [{ accreditedAt: { not: null } }, { status: "COMPLETED" }] },
      { OR: [{ accreditedUntil: null }, { accreditedUntil: { gte: now } }] }
    ]
  };
}

/**
 * Porcentaje de cumplimiento: acreditados entre asignados, hacia abajo, para que nadie
 * salga en verde por redondeo. Sin asignados no hay porcentaje.
 */
export function compliancePercent(accredited: number, assigned: number): number | null {
  return assigned > 0 ? Math.floor((accredited * 100) / assigned) : null;
}
