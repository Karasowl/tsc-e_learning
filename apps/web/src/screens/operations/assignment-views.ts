/** Qué se está viendo en Asignaciones según sus filtros, y qué decir cuando no hay nadie. */
import type { TrainingStatus } from "@/lib/contract";
import { TRAINING } from "@/ui";

type View = {
  title: string;
  /** Qué significa y qué toca hacer. */
  lead: string;
  /** No hay nadie así. */
  none: string;
};

const BY_STATUS: Record<TrainingStatus, View> = {
  OVERDUE: {
    title: "Fuera de plazo",
    lead: "No acreditaron a tiempo. Recuérdales lo que les falta o dales otra fecha.",
    none: "Nadie está fuera de plazo"
  },
  REINFORCEMENT: {
    title: "Por reforzar",
    lead: "Reprobaron su examen. Vuelven a presentarlo cuando alguien los refuerza y lo libera.",
    none: "Nadie está esperando refuerzo"
  },
  EXPIRED: {
    title: "Acreditaciones vencidas",
    lead: "Ya no cuentan para el cumplimiento. Pide que las renueven.",
    none: "Ninguna acreditación está vencida"
  },
  WAITING_SESSION: {
    title: "Esperan capacitación en sitio",
    lead: "Su examen se abre cuando registres que ya la tomaron.",
    none: "Nadie está esperando capacitación en sitio"
  },
  NOT_STARTED: { title: "Sin empezar", lead: "Ya tienen el curso y todavía no lo abren.", none: "Todos ya empezaron" },
  IN_PROGRESS: { title: "En curso", lead: "Ya empezaron y van a tiempo.", none: "Nadie va a la mitad de un curso" },
  COMPLETED: { title: "Acreditadas", lead: "Aprobaron y su acreditación está vigente.", none: "Todavía nadie acredita" },
  SUSPENDED: { title: "En pausa", lead: "No les corre el plazo ni cuentan para el cumplimiento.", none: "Nada está en pausa" }
};

const BY_DUE: Record<string, View> = {
  WEEK: { title: "Plazo por vencer", lead: "Les quedan 7 días o menos para acreditar.", none: "A nadie se le vence el plazo en 7 días" },
  EXPIRING: { title: "Acreditaciones por vencer", lead: "Están por caducar y ya se pueden renovar.", none: "Ninguna acreditación está por vencer" }
};

const EVERYTHING: View = {
  title: "Asignaciones",
  lead: "Quién va mal en sus cursos y qué hacer con ellos.",
  none: "Todavía no hay cursos asignados"
};

const isStatus = (value: string): value is TrainingStatus => value in BY_STATUS;

export function viewOf({ status, due }: { status: string; due: string }): View {
  const byDue = BY_DUE[due];
  const byStatus = isStatus(status) ? BY_STATUS[status] : undefined;
  if (byDue && byStatus && isStatus(status)) {
    return { ...byDue, title: `${byDue.title}, ${TRAINING[status].label.toLowerCase()}`, none: "Nadie coincide con esos filtros" };
  }
  return byDue ?? byStatus ?? EVERYTHING;
}
