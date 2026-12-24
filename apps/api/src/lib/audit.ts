/**
 * Bitácora: quién hizo qué, a quién y cuándo. La tabla guarda la acción como texto, así
 * que agregar una nueva aquí no pide cambiar la base.
 */
import { getPrisma } from "@tsc-capacita/db";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { AuditOptions, AuditRow, AuditTarget } from "../contract.js";
import { personRef, personSelect } from "./views.js";

/** Cada acción y cómo se lee en la bitácora. No se repiten nombres: con ellos se filtra. */
export const AUDIT_ACTIONS = {
  USER_CREATED: "Alta de persona",
  USER_INVITED: "Invitación",
  USER_INVITE_ACTIVATED: "Cuenta activada",
  USER_UPDATED: "Datos de una persona",
  USER_STATUS_CHANGED: "Alta o baja de cuenta",
  USER_ROLE_GRANTED: "Rol agregado",
  USER_ROLE_REVOKED: "Rol retirado",
  USER_PASSWORD_RESET: "Contraseña",
  USER_ACCESS_SENT: "Enlace de acceso",
  USER_PERMISSIONS_CHANGED: "Permisos",
  USER_SESSIONS_CLOSED: "Sesiones cerradas",
  USER_DELETED: "Cuenta eliminada",
  USERS_IMPORTED: "Alta por archivo",
  ENROLLMENT_GRANTED: "Asignación",
  ENROLLMENT_REVOKED: "Asignación retirada",
  ENROLLMENT_BULK_UPDATED: "Cambio en asignaciones",
  TRAINING_SESSION_CHANGED: "Capacitación en sitio",
  EXAM_RELEASED: "Examen liberado",
  REINFORCEMENT_CHANGED: "Refuerzo",
  COURSE_CREATED: "Curso creado",
  COURSE_UPDATED: "Curso modificado",
  COURSE_PUBLISHED: "Curso publicado",
  COURSE_UNPUBLISHED: "Curso retirado",
  COURSE_ARCHIVED: "Curso archivado",
  COURSE_DELETED: "Curso eliminado",
  COURSE_REVIEW_REQUESTED: "Curso enviado a revisión",
  COURSE_REVIEW_RETURNED: "Curso regresado con comentarios",
  SURVEY_CHANGED: "Encuesta a instructores",
  CERTIFICATE_ISSUED_BY_ADMIN: "Constancia emitida",
  CERTIFICATE_REVOKED: "Constancia revocada",
  CERTIFICATE_TRACKED: "Entrega de constancias",
  CERTIFICATE_DESIGN_CHANGED: "Diseño de constancias",
  CLIENT_CHANGED: "Cliente",
  SERVICE_CHANGED: "Servicio",
  SERVICE_PEOPLE_CHANGED: "Gente de un servicio",
  JOB_PROFILE_CHANGED: "Puesto",
  CLIENT_REPORT_CREATED: "Reporte para cliente",
  CLIENT_REPORT_SENT: "Reporte enviado al cliente",
  CLIENT_REPORT_DELETED: "Reporte eliminado",
  CLIENT_REPORT_DOWNLOADED: "Reporte a cliente descargado",
  REPORT_EXPORTED: "Reporte de capacitación descargado",
  ANNOUNCEMENT_PUBLISHED: "Anuncio publicado",
  ANNOUNCEMENT_CHANGED: "Anuncio",
  NOTIFICATION_RULE_CREATED: "Regla de correo nueva",
  NOTIFICATION_RULE_UPDATED: "Regla de correo modificada",
  NOTIFICATION_RULE_DELETED: "Regla de correo eliminada",
  SETTINGS_CHANGED: "Ajustes"
} as const;
export type AuditActionName = keyof typeof AUDIT_ACTIONS;
const actionLabel = (action: string) => (AUDIT_ACTIONS as Record<string, string | undefined>)[action];

const AUDIT_TARGETS: Record<AuditTarget, true> = {
  USER: true,
  COURSE: true,
  ENROLLMENT: true,
  SESSION: true,
  CLIENT: true,
  SERVICE: true,
  JOB_PROFILE: true,
  CLIENT_REPORT: true,
  SIGNATORY: true,
  CERTIFICATE_TEMPLATE: true,
  ANNOUNCEMENT: true,
  EMAIL_RULE: true,
  SETTINGS: true
};

/** Las versiones anteriores lo guardaban en minúsculas, y algunas cosas ya no se anotan así. */
function readTarget(stored: string | null): AuditTarget | null {
  const name = (stored ?? "").toUpperCase().replaceAll("-", "_");
  return name in AUDIT_TARGETS ? (name as AuditTarget) : null;
}

export const auditSelect = {
  id: true,
  createdAt: true,
  action: true,
  summary: true,
  targetType: true,
  targetId: true,
  metadata: true,
  actor: { select: { displayName: true } }
} satisfies Prisma.AuditEventSelect;
type AuditRecord = Prisma.AuditEventGetPayload<{ select: typeof auditSelect }>;

const ids = z.array(z.string()).catch([]);
const involved = z.object({ userIds: ids, courseIds: ids }).catch({ userIds: [], courseIds: [] });

/**
 * Qué se puede abrir. Una asignación o varias constancias juntas no tienen pantalla propia: se abre a la
 * persona y, si fueron varias, el curso, siempre que sea uno solo.
 */
function targetOf({ targetType, targetId, metadata }: AuditRecord): Pick<AuditRow, "targetType" | "targetId"> {
  if (targetId) {
    return { targetType: readTarget(targetType), targetId };
  }
  const { userIds, courseIds } = involved.parse(metadata);
  if (userIds.length === 1) {
    return { targetType: "USER", targetId: userIds[0]! };
  }
  return courseIds.length === 1 ? { targetType: "COURSE", targetId: courseIds[0]! } : { targetType: readTarget(targetType), targetId: null };
}

export function auditRow(row: AuditRecord): AuditRow {
  return {
    id: row.id,
    date: row.createdAt.toISOString(),
    actorName: row.actor?.displayName ?? null,
    action: row.action,
    actionLabel: actionLabel(row.action) ?? "Otro cambio",
    summary: row.summary,
    ...targetOf(row)
  };
}

/**
 * Las acciones y las personas que sí aparecen: un filtro no ofrece lo que no va a encontrar.
 * Cada guardia activa su cuenta y ya: con todos ellos, encontrar a quien administra sería buscar entre cientos.
 */
export async function auditOptions(): Promise<AuditOptions> {
  const prisma = getPrisma();
  const [actions, busy] = await Promise.all([
    prisma.auditEvent.groupBy({ by: ["action"] }),
    prisma.$queryRaw<Array<{ id: string }>>`
      SELECT DISTINCT "actorId" AS id FROM "AuditEvent" WHERE "actorId" IS NOT NULL AND "targetId" IS DISTINCT FROM "actorId"`
  ]);
  const actors = await prisma.user.findMany({ where: { id: { in: busy.map((row) => row.id) } }, select: personSelect });
  return {
    actions: actions
      .flatMap(({ action }) => {
        const label = actionLabel(action);
        return label ? [{ action, label }] : [];
      })
      .sort((a, b) => a.label.localeCompare(b.label, "es")),
    actors: actors.map(personRef).sort((a, b) => a.name.localeCompare(b.name, "es"))
  };
}

/** Todo lo que le ha pasado a una persona, también en los cambios de muchos a la vez. */
export const auditAboutPerson = (userId: string): Prisma.AuditEventWhereInput => ({
  OR: [{ targetId: userId }, { metadata: { path: ["userIds"], array_contains: userId } }]
});

type AuditLogger = { warn: (obj: unknown, msg?: string) => void };

/**
 * Anota una acción. Anotar nunca debe tumbar lo que ya se hizo: si falla, solo queda en el
 * registro del servidor.
 *
 * `summary` se lee tal cual en la bitácora: nombra a la persona y el curso, y dice el valor
 * de antes y el nuevo. Si el cambio es de muchas personas, `metadata.userIds` lleva la lista
 * completa, para que salga en la historia de cada una.
 */
export async function logAdminAction(input: {
  actorId: string | null;
  action: AuditActionName;
  summary: string;
  targetType?: AuditTarget;
  targetId?: string;
  metadata?: Prisma.InputJsonValue;
  logger?: AuditLogger;
}): Promise<void> {
  try {
    await getPrisma().auditEvent.create({
      data: {
        actorId: input.actorId,
        action: input.action,
        summary: input.summary,
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        ...(input.metadata === undefined ? {} : { metadata: input.metadata })
      }
    });
  } catch (error) {
    input.logger?.warn({ err: error, action: input.action }, "No se pudo registrar el evento de auditoría");
  }
}
