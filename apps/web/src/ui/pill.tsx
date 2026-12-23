"use client";

/**
 * Etiquetas de estado. Cada estado del contrato tiene aquí su texto, su color y su icono,
 * y sale igual en toda la app. El color nunca va solo.
 */
import type { ReactNode } from "react";
import {
  Archive,
  Ban,
  BadgeCheck,
  CalendarClock,
  CalendarX,
  Check,
  Circle,
  CircleCheck,
  CircleDashed,
  CirclePause,
  CirclePlay,
  ClipboardCheck,
  Clock,
  Eye,
  FileClock,
  Hammer,
  Hourglass,
  Lock,
  Mail,
  MailCheck,
  MailWarning,
  MapPin,
  PenLine,
  Printer,
  RotateCcw,
  TriangleAlert,
  UserCheck,
  UserX,
  type LucideIcon
} from "lucide-react";
import type {
  AttemptRow,
  CertificateCard,
  CertificateStage,
  CourseStatus,
  EmailLogRow,
  ExamState,
  ReinforcementMethod,
  ReinforcementRow,
  Role,
  SessionStatus,
  SiteOrdersState,
  TrafficLight,
  TrainingStatus,
  UserStatus
} from "@/lib/contract";
import { cx } from "./cx";
import styles from "./pill.module.css";

export type Tone = "neutral" | "ok" | "warn" | "bad" | "info" | "red";
export type Look = { label: string; tone: Tone; icon: LucideIcon };

export function Pill({ children, tone = "neutral", icon: Icon }: { children: ReactNode; tone?: Tone; icon?: LucideIcon | undefined }) {
  return (
    <span className={cx(styles.pill, !Icon && styles.plain, tone !== "neutral" && styles[tone])}>
      {Icon ? <Icon aria-hidden /> : null}
      <span>{children}</span>
    </span>
  );
}

/** Cantidad pendiente junto a un icono o una pestaña. */
export const Badge = ({ count, label }: { count: number; label?: string }) =>
  count > 0 ? (
    <span className={styles.badge} {...(label ? { "aria-label": label } : {})}>
      {count > 99 ? "99+" : count}
    </span>
  ) : null;

const pill =
  <K extends string>(looks: Record<K, Look>) =>
  // eslint-disable-next-line react/display-name
  ({ of }: { of: K }) => {
    const { label, tone, icon } = looks[of];
    return (
      <Pill tone={tone} icon={icon}>
        {label}
      </Pill>
    );
  };

export const TRAINING: Record<TrainingStatus, Look> = {
  NOT_STARTED: { label: "Sin empezar", tone: "neutral", icon: CircleDashed },
  IN_PROGRESS: { label: "En curso", tone: "info", icon: CirclePlay },
  WAITING_SESSION: { label: "Espera capacitación en sitio", tone: "info", icon: MapPin },
  REINFORCEMENT: { label: "Por reforzar", tone: "warn", icon: Hammer },
  OVERDUE: { label: "Fuera de plazo", tone: "bad", icon: CalendarX },
  COMPLETED: { label: "Acreditado", tone: "ok", icon: CircleCheck },
  EXPIRED: { label: "Vencida", tone: "bad", icon: RotateCcw },
  SUSPENDED: { label: "En pausa", tone: "neutral", icon: CirclePause }
};
export const TrainingPill = pill(TRAINING);

export const LIGHT: Record<TrafficLight, Look> = {
  GREEN: { label: "En regla", tone: "ok", icon: CircleCheck },
  YELLOW: { label: "Por corregir", tone: "warn", icon: TriangleAlert },
  RED: { label: "Con plan de acción", tone: "bad", icon: TriangleAlert },
  NONE: { label: "Sin datos", tone: "neutral", icon: Circle }
};
export const LightPill = pill(LIGHT);

export const COURSE: Record<CourseStatus, Look> = {
  DRAFT: { label: "Borrador", tone: "neutral", icon: PenLine },
  IN_REVIEW: { label: "En revisión", tone: "warn", icon: Eye },
  PUBLISHED: { label: "Publicado", tone: "ok", icon: CircleCheck },
  ARCHIVED: { label: "Archivado", tone: "neutral", icon: Archive }
};
export const CoursePill = pill(COURSE);

export const EXAM: Record<ExamState, Look> = {
  READY: { label: "Listo para presentar", tone: "info", icon: ClipboardCheck },
  IN_PROGRESS: { label: "Lo dejaste a medias", tone: "warn", icon: Hourglass },
  PASSED: { label: "Acreditado", tone: "ok", icon: CircleCheck },
  LOCKED_COURSE: { label: "Falta un curso antes", tone: "neutral", icon: Lock },
  LOCKED_LESSONS: { label: "Faltan clases", tone: "neutral", icon: Lock },
  LOCKED_SESSION: { label: "Falta la capacitación en sitio", tone: "neutral", icon: MapPin },
  REINFORCEMENT: { label: "Por reforzar", tone: "warn", icon: Hammer },
  NO_ATTEMPTS: { label: "Sin intentos", tone: "bad", icon: Ban },
  PAUSED: { label: "En pausa", tone: "neutral", icon: CirclePause },
  UNAVAILABLE: { label: "Todavía no disponible", tone: "neutral", icon: Clock }
};
export const ExamPill = pill(EXAM);

export const ATTEMPT: Record<AttemptRow["status"], Look> = {
  IN_PROGRESS: { label: "Presentando", tone: "info", icon: Hourglass },
  PASSED: { label: "Aprobado", tone: "ok", icon: CircleCheck },
  FAILED: { label: "Reprobado", tone: "bad", icon: TriangleAlert },
  VOIDED: { label: "Anulado", tone: "neutral", icon: Ban }
};
export const AttemptPill = pill(ATTEMPT);

export const USER: Record<UserStatus, Look> = {
  ACTIVE: { label: "Activa", tone: "ok", icon: UserCheck },
  INVITED: { label: "Falta que active", tone: "warn", icon: Mail },
  DISABLED: { label: "Dada de baja", tone: "neutral", icon: UserX }
};
export const UserPill = pill(USER);

export const SESSION: Record<SessionStatus, Look> = {
  SCHEDULED: { label: "Programada", tone: "info", icon: CalendarClock },
  DONE: { label: "Realizada", tone: "ok", icon: CircleCheck },
  CANCELLED: { label: "Cancelada", tone: "neutral", icon: Ban }
};
export const SessionPill = pill(SESSION);

export const REINFORCEMENT: Record<ReinforcementRow["status"], Look> = {
  PENDING: { label: "Por reforzar", tone: "warn", icon: Hammer },
  RELEASED: { label: "Examen liberado", tone: "ok", icon: CircleCheck },
  CANCELLED: { label: "Ya no hizo falta", tone: "neutral", icon: Ban }
};
export const ReinforcementPill = pill(REINFORCEMENT);

/** El camino del papel. */
export const STAGE: Record<CertificateStage, Look> = {
  ISSUED: { label: "Por imprimir", tone: "info", icon: BadgeCheck },
  PRINTED: { label: "Impresa", tone: "info", icon: Printer },
  SIGNED: { label: "Firmada", tone: "warn", icon: PenLine },
  DELIVERED: { label: "Entregada", tone: "ok", icon: Check }
};
export const StagePill = pill(STAGE);

export const SITE_ORDERS: Record<SiteOrdersState, Look> = {
  MISSING: { label: "Sin consignas", tone: "bad", icon: TriangleAlert },
  DRAFT: { label: "Consignas en borrador", tone: "warn", icon: FileClock },
  PUBLISHED: { label: "Consignas al día", tone: "ok", icon: CircleCheck }
};
export const SiteOrdersPill = pill(SITE_ORDERS);

export const EMAIL: Record<EmailLogRow["status"], Look> = {
  PENDING: { label: "Por enviar", tone: "info", icon: Clock },
  SENT: { label: "Enviado", tone: "ok", icon: MailCheck },
  FAILED: { label: "No se pudo enviar", tone: "bad", icon: MailWarning },
  SKIPPED: { label: "No tiene correo", tone: "neutral", icon: Ban }
};
export const EmailPill = pill(EMAIL);

/** Vigencia de una constancia. */
export function CertificatePill({ of }: { of: Pick<CertificateCard, "status" | "daysLeft" | "current"> }) {
  if (of.status === "REVOKED") {
    return (
      <Pill tone="bad" icon={Ban}>
        Revocada
      </Pill>
    );
  }
  if (!of.current) {
    return (
      <Pill icon={Archive}>Anterior</Pill>
    );
  }
  if (of.daysLeft !== null && of.daysLeft < 0) {
    return (
      <Pill tone="bad" icon={RotateCcw}>
        Vencida
      </Pill>
    );
  }
  if (of.daysLeft !== null && of.daysLeft <= 30) {
    return (
      <Pill tone="warn" icon={CalendarClock}>
        {of.daysLeft === 0 ? "Vence hoy" : of.daysLeft === 1 ? "Vence mañana" : `Vence en ${of.daysLeft} días`}
      </Pill>
    );
  }
  return (
    <Pill tone="ok" icon={BadgeCheck}>
      Vigente
    </Pill>
  );
}

export const ROLE_LABEL: Record<Role, string> = {
  SUPERADMIN: "Superadministración",
  ADMIN: "Administración",
  TEACHER: "Instrucción",
  STUDENT: "Colaborador"
};

export const METHOD_LABEL: Record<ReinforcementMethod, string> = {
  EN_SITIO: "En sitio",
  LLAMADA: "Por llamada",
  VIDEOLLAMADA: "Por videollamada",
  PLATAFORMA: "Repasando en la app"
};
