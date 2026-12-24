/**
 * Lo que espera a que alguien haga algo, de lo más urgente a lo menos. Cada tarea se cuenta con
 * las reglas de la pantalla a la que lleva, y solo le sale a quien la puede resolver.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { TaskItem } from "../contract.js";
import { assignmentWhere, type AssignmentFilters } from "./assignment-filters.js";
import { can, isAdmin, type AuthContext } from "./auth.js";
import { pendingCertificates } from "./certificate-queries.js";
import { personScope, reinforcementScope, serviceScope } from "./scope.js";
import { getSettings } from "./settings.js";
import { plural } from "./text.js";
import { daysUntil, endOfLocalDay, startOfLocalDay } from "./time.js";
import { trainingStatusWhere, type TrainingStatus } from "./training-status.js";
import { sessionScope } from "./training-sessions.js";

/** Regresados de revisión. En un borrador, la nota de revisión es la de quien lo regresó. */
export const RETURNED = { status: "DRAFT", reviewNote: { not: null } } satisfies Prisma.CourseWhereInput;

type Task = Pick<TaskItem, "key" | "label" | "tone"> & {
  href: string | ((auth: AuthContext) => string);
  /** La puede resolver, y puede abrir la pantalla a la que lleva. */
  allow: (auth: AuthContext) => boolean;
  look: (auth: AuthContext, now: Date) => Promise<Pick<TaskItem, "count" | "detail">>;
};

/** Exámenes cerrados que esperan a que alguien refuerce a la persona. */
export const openReinforcements = (auth: AuthContext): Prisma.ReinforcementWhereInput => ({
  AND: [reinforcementScope(auth), { status: "PENDING", user: { status: { not: "DISABLED" } } }]
});

/** Cuántas salen en Asignaciones con ese filtro. */
const assignments = async (auth: AuthContext, now: Date, filters: AssignmentFilters & { status?: TrainingStatus }) => {
  const { status, ...rest } = filters;
  return getPrisma().enrollment.count({
    where: { AND: [await assignmentWhere(auth, rest, now), status ? trainingStatusWhere(status, now) : {}] }
  });
};

/** Ya terminaron y nadie las ha cerrado. Si nadie puso cuánto dura, termina al acabar su día. */
async function unclosedSessions(auth: AuthContext, now: Date): Promise<number> {
  const started = await getPrisma().trainingSession.findMany({
    where: { AND: [sessionScope(auth), { status: "SCHEDULED", startsAt: { lt: now } }] },
    take: 1000,
    select: { startsAt: true, durationMin: true }
  });
  return started.filter(({ startsAt, durationMin }) => {
    const end = durationMin ? new Date(startsAt.getTime() + durationMin * 60_000) : endOfLocalDay(startsAt);
    return end < now;
  }).length;
}

const TASKS: Task[] = [
  {
    key: "reinforcements",
    label: "Por reforzar",
    tone: "RED",
    href: "/gestion/refuerzos",
    allow: (auth) => can(auth, "TRAINING_RELEASE"),
    look: async (auth, now) => {
      const { _count, _min } = await getPrisma().reinforcement.aggregate({
        where: openReinforcements(auth),
        _count: { _all: true },
        _min: { createdAt: true }
      });
      const days = _min.createdAt ? daysUntil(now, _min.createdAt) : 0;
      return {
        count: _count._all,
        detail:
          days > 0
            ? `El caso más antiguo lleva ${plural(days, "día", "días")} esperando.`
            : "Su examen está cerrado hasta que alguien los refuerce."
      };
    }
  },
  {
    key: "overdue",
    label: "Fuera de plazo",
    tone: "RED",
    href: "/gestion/asignaciones?status=OVERDUE",
    allow: (auth) => can(auth, "ASSIGNMENTS_MANAGE"),
    look: async (auth, now) => ({
      count: await assignments(auth, now, { status: "OVERDUE" }),
      detail: "No acreditaron a tiempo, sin contar a quienes están por reforzar."
    })
  },
  {
    key: "expired",
    label: "Acreditaciones vencidas",
    tone: "RED",
    href: "/gestion/asignaciones?status=EXPIRED",
    allow: (auth) => can(auth, "ASSIGNMENTS_MANAGE"),
    look: async (auth, now) => ({
      count: await assignments(auth, now, { status: "EXPIRED" }),
      detail: "Ya no cuentan para el cumplimiento. Pide que las renueven."
    })
  },
  {
    key: "sessions-unclosed",
    label: "Capacitaciones por cerrar",
    tone: "YELLOW",
    href: "/gestion/sesiones?status=SCHEDULED",
    allow: (auth) => can(auth, "TRAINING_RELEASE"),
    look: async (auth, now) => ({
      count: await unclosedSessions(auth, now),
      detail: "Ya pasó su hora. Pasa lista y ciérralas para que conste quién fue."
    })
  },
  {
    key: "certificates-pending",
    label: "Constancias por emitir",
    tone: "YELLOW",
    href: "/gestion/constancias?vista=pendientes",
    allow: (auth) => can(auth, "CERTIFICATES_ISSUE"),
    look: async (auth, now) => ({
      count: (await pendingCertificates(auth, now)).length,
      detail: "Ya acreditaron y todavía no tienen la suya."
    })
  },
  {
    key: "due-week",
    label: "Plazo por vencer",
    tone: "YELLOW",
    href: "/gestion/asignaciones?due=WEEK",
    allow: (auth) => can(auth, "ASSIGNMENTS_MANAGE"),
    look: async (auth, now) => ({
      count: await assignments(auth, now, { due: "WEEK" }),
      detail: "Les quedan 7 días o menos para acreditar."
    })
  },
  {
    key: "sessions-waiting",
    label: "Esperan capacitación en sitio",
    tone: "YELLOW",
    href: "/gestion/asignaciones?status=WAITING_SESSION",
    allow: (auth) => can(auth, "TRAINING_RELEASE"),
    look: async (auth, now) => ({
      count: await assignments(auth, now, { status: "WAITING_SESSION" }),
      detail: "Su examen se abre cuando registres que ya la tomaron."
    })
  },
  {
    key: "orders-missing",
    label: "Servicios sin consignas",
    tone: "YELLOW",
    href: "/gestion/servicios?consignas=MISSING",
    allow: (auth) => can(auth, "COURSES_CREATE"),
    look: async (auth) => ({
      count: await getPrisma().service.count({
        where: {
          AND: [
            serviceScope(auth),
            { status: "ACTIVE", courses: { none: { course: { kind: "SITE_ORDERS", status: { not: "ARCHIVED" } } } } }
          ]
        }
      }),
      detail: "Su gente todavía no tiene por escrito cómo se trabaja ahí."
    })
  },
  {
    key: "courses-review",
    label: "Cursos por revisar",
    tone: "YELLOW",
    href: "/gestion/cursos?status=IN_REVIEW",
    // Publicar un curso ajeno pide los dos permisos.
    allow: (auth) => can(auth, "COURSES_PUBLISH") && can(auth, "COURSES_ALL"),
    look: async () => ({
      count: await getPrisma().course.count({ where: { status: "IN_REVIEW" } }),
      detail: "Esperan tu visto bueno para publicarse."
    })
  },
  {
    key: "courses-returned",
    label: "Cursos con comentarios",
    tone: "YELLOW",
    // Quien ve los de todos llega solo a los suyos, que son los que se cuentan.
    href: (auth) => `/gestion/cursos?status=RETURNED${isAdmin(auth) || can(auth, "COURSES_ALL") ? `&teacherId=${auth.userId}` : ""}`,
    allow: (auth) => can(auth, "COURSES_CREATE"),
    look: async (auth) => ({
      count: await getPrisma().course.count({ where: { AND: [RETURNED, { teacherId: auth.userId }] } }),
      detail: "Te los regresaron de revisión. Corrígelos y vuelve a mandarlos."
    })
  },
  {
    key: "expiring",
    label: "Acreditaciones por vencer",
    tone: "YELLOW",
    href: "/gestion/asignaciones?due=EXPIRING",
    allow: (auth) => can(auth, "ASSIGNMENTS_MANAGE"),
    look: async (auth, now) => {
      const { certificates } = await getSettings();
      return {
        count: await assignments(auth, now, { due: "EXPIRING" }),
        detail: `Vencen en ${plural(certificates.expiringDays, "día", "días")} o menos. Ya se pueden renovar.`
      };
    }
  },
  {
    key: "emails-failed",
    label: "Correos que no salieron",
    tone: "YELLOW",
    href: "/gestion/avisos?vista=correos",
    allow: (auth) => isAdmin(auth) && can(auth, "ANNOUNCEMENTS_PUBLISH"),
    look: async (_auth, now) => ({
      // Los de antes ya no tiene caso volver a mandarlos.
      count: await getPrisma().notificationLog.count({ where: { status: "FAILED", createdAt: { gte: startOfLocalDay(now, -6) } } }),
      detail: "Son de los últimos 7 días. Revisa la dirección y vuelve a mandarlos."
    })
  },
  {
    key: "people-invited",
    label: "Cuentas sin activar",
    tone: "INFO",
    href: "/gestion/personas?status=INVITED",
    allow: (auth) => can(auth, "PEOPLE_MANAGE") && can(auth, "PEOPLE_VIEW"),
    look: async (auth) => ({
      count: await getPrisma().user.count({ where: { AND: [personScope(auth), { status: "INVITED" }] } }),
      detail: "Todavía no entran por primera vez. Mándales su acceso otra vez."
    })
  }
];

export async function dashboardTasks(auth: AuthContext, now: Date): Promise<TaskItem[]> {
  const tasks = await Promise.all(
    TASKS.filter((task) => task.allow(auth)).map(async ({ key, label, tone, href, look }) => ({
      key,
      label,
      tone,
      href: typeof href === "string" ? href : href(auth),
      ...(await look(auth, now))
    }))
  );
  return tasks.filter((task) => task.count > 0);
}
