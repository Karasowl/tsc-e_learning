/** Qué curso va primero en el inicio de una persona. Funciones puras. */
import type { LearnerHome } from "../contract.js";
import type { LearnerCourse } from "./course-cards.js";
import { SOON_DAYS } from "./next-step.js";

/**
 * Turno de cada curso, del más urgente al que ya no pide nada. Hasta START son cosas que
 * la persona puede hacer ahora mismo.
 */
const TURN = {
  EXAM_WITH_CLOCK: 0,
  EXAM_OPEN: 1,
  OVERDUE: 2,
  EXPIRED: 3,
  DUE_SOON: 4,
  EXAM_AGAIN: 5,
  CONTINUE: 6,
  START: 7,
  WAIT: 8,
  CLOSED: 9,
  PAUSED: 10,
  RENEW: 11,
  DONE: 12
} as const;
type Turn = (typeof TURN)[keyof typeof TURN];

/** Tienen una fecha encima, o ya se les pasó. */
const PRESSING: ReadonlySet<Turn> = new Set([TURN.EXAM_WITH_CLOCK, TURN.OVERDUE, TURN.EXPIRED, TURN.DUE_SOON, TURN.RENEW]);

const isSoon = (daysLeft: number | null) => daysLeft !== null && daysLeft <= SOON_DAYS;

function turnOf({ card, step, exams, accreditedDaysLeft }: LearnerCourse): Turn {
  switch (step.kind) {
    case "EXAM_OPEN":
      return exams.some((exam) => exam.state === "IN_PROGRESS" && exam.minutes !== null) ? TURN.EXAM_WITH_CLOCK : TURN.EXAM_OPEN;
    case "RENEW":
      return card.status === "EXPIRED" ? TURN.EXPIRED : isSoon(accreditedDaysLeft) ? TURN.DUE_SOON : TURN.RENEW;
    case "WAIT":
      return TURN.WAIT;
    case "CLOSED":
      return TURN.CLOSED;
    case "PAUSED":
      return TURN.PAUSED;
    case "DONE":
      return TURN.DONE;
    case "LESSON":
    case "EXAM_READY":
      if (card.overdue) {
        return TURN.OVERDUE;
      }
      if (isSoon(card.daysLeft)) {
        return TURN.DUE_SOON;
      }
      if (step.kind === "EXAM_READY" && exams.some((exam) => exam.state === "READY" && exam.attemptsUsed > 0)) {
        return TURN.EXAM_AGAIN;
      }
      return card.status === "NOT_STARTED" ? TURN.START : TURN.CONTINUE;
  }
}

/** Lo pendiente por urgencia y, al final, lo acreditado. */
export function byUrgency(courses: LearnerCourse[]): LearnerCourse[] {
  const recent = (course: LearnerCourse) => course.enrollment?.lastActivityAt?.getTime() ?? 0;
  // Lo que no tiene fecha va después de lo que sí.
  const date = ({ card }: LearnerCourse) => Date.parse(card.dueAt ?? card.accreditedUntil ?? "9999-12-31");
  return courses
    .map((course) => ({ course, turn: turnOf(course) }))
    .sort(
      (a, b) =>
        a.turn - b.turn ||
        (a.turn === TURN.CONTINUE ? recent(b.course) - recent(a.course) : 0) ||
        date(a.course) - date(b.course) ||
        a.course.card.title.localeCompare(b.course.card.title, "es") ||
        (a.course.card.id < b.course.card.id ? -1 : 1)
    )
    .map((item) => item.course);
}

/**
 * Lo más urgente que puede hacer. Si nada depende de ella, dice qué está esperando, y si
 * ya acreditó todo, se lo reconoce. Null si no tiene cursos. `courses` ya viene ordenado.
 */
export function homeNext(courses: LearnerCourse[]): LearnerHome["next"] {
  const first = (matches: (turn: Turn) => boolean) => courses.find((course) => matches(turnOf(course)));
  const pending =
    first((turn) => turn <= TURN.START) ?? first((turn) => turn === TURN.RENEW) ?? first((turn) => turn <= TURN.CLOSED);
  const done = courses.filter((course) => course.step.kind === "DONE").length;
  if (!pending && done > 0) {
    return {
      kind: "DONE",
      label: "Ver mis constancias",
      href: "/constancias",
      title: "Vas al día",
      detail: done === 1 ? "Ya acreditaste tu curso. Buen trabajo." : `Ya acreditaste tus ${done} cursos. Buen trabajo.`,
      tone: "DONE",
      coverUrl: null
    };
  }
  const course = pending ?? courses[0];
  return course
    ? {
        ...course.card.next,
        title: course.card.title,
        detail: course.step.detail,
        tone: PRESSING.has(turnOf(course)) || course.card.overdue ? "WARN" : "NORMAL",
        coverUrl: course.card.coverUrl
      }
    : null;
}
