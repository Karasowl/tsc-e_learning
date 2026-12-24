/**
 * Lo que sigue en un curso: qué dice el botón, a dónde lleva y por qué. Es la misma
 * respuesta en el inicio, en la lista y en la ficha. No lee la base.
 *
 * Lo lee alguien en su teléfono, a veces con prisa: cada texto dice qué hacer o a quién
 * acudir, sin más.
 */
import type { CourseCard, ExamCard, ExamState } from "../contract.js";
import { listText, plural, sentence } from "./text.js";
import { formatDateTime, formatLongDate } from "./time.js";

/**
 * EXAM_OPEN   tiene un examen empezado
 * EXAM_READY  puede presentar el examen
 * LESSON      le toca una clase
 * RENEW       puede renovar
 * WAIT        depende de alguien más: refuerzo, capacitación en sitio, otro intento
 * CLOSED      pide terminar otro curso antes, o lo quitaron por ahora
 * PAUSED      en pausa
 * DONE        acreditado
 */
type StepKind = "EXAM_OPEN" | "EXAM_READY" | "LESSON" | "RENEW" | "WAIT" | "CLOSED" | "PAUSED" | "DONE";

export type Step = CourseCard["next"] & {
  kind: StepKind;
  /** La razón, en una o dos frases. */
  detail: string;
};

type StepFacts = {
  courseId: string;
  status: CourseCard["status"];
  published: boolean;
  overdue: boolean;
  dueAt: Date | null;
  daysLeft: number | null;
  accreditedUntil: Date | null;
  /** Curso que tiene que terminar antes y por qué. `assigned`: está en su lista y lo puede abrir. */
  missing: { id: string; title: string; assigned: boolean; reason: string } | null;
  lessons: Array<{ id: string; done: boolean }>;
  exams: ExamCard[];
  /** Falta que tome la capacitación en sitio. `startsAt`: ya lo convocaron a una. */
  session: { startsAt: Date | null } | null;
  /** El refuerzo que espera en esta vuelta. */
  reinforcement: { assigneeName: string | null; scheduledFor: Date | null } | null;
  canRenew: boolean;
  certificateId: string | null;
};

/** Desde cuántos días antes un plazo ya corre prisa. */
export const SOON_DAYS = 7;

const ASK = "Pregúntale a tu supervisor.";

export function nextStep(facts: StepFacts): Step {
  const course = `/cursos/${facts.courseId}`;
  const exam = (state: ExamState) => facts.exams.find((item) => item.state === state);

  // Lo que ya empezó se puede terminar, aunque después hayan puesto el curso en pausa.
  const open = exam("IN_PROGRESS");
  if (open) {
    return { kind: "EXAM_OPEN", label: "Seguir el examen", href: `/examen/${open.id}`, detail: open.stateText };
  }
  if (facts.status === "SUSPENDED") {
    return { kind: "PAUSED", label: "En pausa", href: course, detail: `Este curso está en pausa. ${ASK}` };
  }
  if (facts.canRenew) {
    const until = formatLongDate(facts.accreditedUntil!);
    return {
      kind: "RENEW",
      label: "Renovar el curso",
      href: course,
      detail:
        facts.status === "EXPIRED"
          ? `Tu acreditación venció el ${until}. Vuelve a tomar el curso para estar al día.`
          : `Tu acreditación vence el ${until}. Renuévala con tiempo.`
    };
  }
  if (facts.status === "COMPLETED") {
    const detail = "Ya acreditaste este curso.";
    return facts.certificateId
      ? { kind: "DONE", label: "Ver mi constancia", href: `/constancias/${facts.certificateId}`, detail }
      : { kind: "DONE", label: "Repasar el curso", href: course, detail };
  }
  if (!facts.published) {
    return { kind: "CLOSED", label: "No disponible por ahora", href: course, detail: ASK };
  }
  if (facts.missing) {
    const { id, title, assigned, reason } = facts.missing;
    return { kind: "CLOSED", label: `Primero termina "${title}"`, href: assigned ? `/cursos/${id}` : course, detail: reason };
  }

  const index = facts.lessons.findIndex((lesson) => !lesson.done);
  if (index >= 0) {
    return {
      kind: "LESSON",
      label: facts.lessons.some((lesson) => lesson.done)
        ? `Seguir en la clase ${index + 1} de ${facts.lessons.length}`
        : "Empezar el curso",
      href: `${course}/clase/${facts.lessons[index]!.id}`,
      detail: `${deadline(facts)}${whatIsLeft(facts)}`
    };
  }
  const ready = exam("READY");
  if (ready) {
    const name = facts.exams.length > 1 ? `"${ready.title}"` : "el examen";
    const again = ready.attemptsUsed > 0;
    const before = again ? "Ya tienes otro intento. " : facts.lessons.length > 0 ? "Ya terminaste las clases. " : "";
    return {
      kind: "EXAM_READY",
      label: again ? `Volver a presentar ${name}` : `Presentar ${name}`,
      href: `/examen/${ready.id}`,
      detail: isPressing(facts) ? `${deadline(facts)}${whatIsLeft(facts)}` : `${deadline(facts) || before}${ready.stateText}`
    };
  }

  // De aquí en adelante no depende de la persona: se le dice qué espera.
  const wait = (label: string, detail: string): Step => ({ kind: "WAIT", label, href: course, detail });
  if (facts.reinforcement) {
    const { assigneeName, scheduledFor } = facts.reinforcement;
    return wait(
      assigneeName ? `En refuerzo: lo verá contigo ${assigneeName}` : "En refuerzo: tu supervisor te va a buscar",
      scheduledFor
        ? sentence(`Tu refuerzo es el ${formatDateTime(scheduledFor)}`)
        : "Después del refuerzo se abre otro intento de tu examen."
    );
  }
  if (facts.session) {
    const { startsAt } = facts.session;
    const when = startsAt ? sentence(`Es el ${formatDateTime(startsAt)}`) : "Tu supervisor te va a decir cuándo es.";
    return wait("Espera tu capacitación en sitio", facts.exams.length > 0 ? `${when} Después se abre tu examen.` : when);
  }
  const spent = exam("NO_ATTEMPTS");
  if (spent) {
    return wait("Pide que te abran otro intento", spent.stateText);
  }
  return facts.exams.some((item) => item.state !== "PASSED")
    ? wait("El examen todavía no está listo", ASK)
    : wait("Ver el curso", "Aquí ya no te falta nada. Si tienes dudas, pregúntale a tu supervisor.");
}

/** Para quien arma o administra el curso: todo está abierto y nada cuenta. */
export function previewStep({ courseId, lessons, exams }: Pick<StepFacts, "courseId" | "lessons" | "exams">): Step {
  const course = `/cursos/${courseId}`;
  const detail = "Lo ves como lo verá un colaborador. Nada de lo que hagas cuenta.";
  if (lessons[0]) {
    return { kind: "LESSON", label: "Ver la primera clase", href: `${course}/clase/${lessons[0].id}`, detail };
  }
  return exams[0]
    ? { kind: "EXAM_READY", label: "Probar el examen", href: `/examen/${exams[0].id}`, detail }
    : { kind: "WAIT", label: "Ver el curso", href: course, detail };
}

function isPressing({ overdue, daysLeft }: StepFacts): boolean {
  return overdue || (daysLeft !== null && daysLeft <= SOON_DAYS);
}

/** Cuándo se le acaba el plazo, con un espacio al final. Vacío si no tiene. */
function deadline({ overdue, dueAt, daysLeft }: StepFacts): string {
  if (overdue) {
    return `Tu plazo terminó${dueAt ? ` el ${formatLongDate(dueAt)}` : ""}, pero todavía puedes acabar el curso. `;
  }
  if (!dueAt || daysLeft === null) {
    return "";
  }
  if (daysLeft > SOON_DAYS) {
    return `Tienes hasta el ${formatLongDate(dueAt)}. `;
  }
  return `Tu plazo termina ${daysLeft === 0 ? "hoy" : daysLeft === 1 ? "mañana" : `en ${daysLeft} días`}. `;
}

/** "Te faltan 2 clases y el examen.", "Te falta 1 clase y el examen." */
function whatIsLeft({ lessons, exams }: StepFacts): string {
  const classes = lessons.filter((lesson) => !lesson.done).length;
  const tests = exams.filter((exam) => exam.state !== "PASSED").length;
  const parts = [
    ...(classes > 0 ? [plural(classes, "clase", "clases")] : []),
    ...(tests > 0 ? [tests === 1 ? "el examen" : `${tests} exámenes`] : [])
  ];
  return `${classes <= 1 && tests <= 1 ? "Te falta" : "Te faltan"} ${listText(parts)}.`;
}
