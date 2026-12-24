/** Lo que el personal hace con un examen cerrado: quién lo atiende, cuándo, y abrir otro intento. */
import type { Prisma } from "@prisma/client";
import type { ExamState } from "../contract.js";
import { changed, changesText } from "./changes.js";
import { examReleased, weakTopics } from "./events.js";
import { takeExamTurn } from "./exam-attempt.js";
import { badRequest, conflict, notFound } from "./http.js";
import { examCard } from "./learner-state.js";
import { notify, transaction, type Db } from "./notify.js";
import { reinforcementStaff } from "./reinforcement-detail.js";
import { listText, sentence } from "./text.js";
import { endOfLocalDay, formatDateTime, startOfLocalDay } from "./time.js";
import { readTopics } from "./topics.js";
import { personRefOrNull, personSelect } from "./views.js";

const caseSelect = {
  status: true,
  userId: true,
  courseId: true,
  topics: true,
  assigneeId: true,
  scheduledFor: true,
  user: { select: { displayName: true } },
  course: { select: { title: true } },
  assignee: { select: personSelect },
  resolvedBy: { select: { displayName: true } }
} satisfies Prisma.ReinforcementSelect;

/** 409 de un caso que ya no está pendiente, con lo que pasó. */
export function resolvedError(item: { status: string; resolvedBy: { displayName: string } | null }) {
  return conflict(
    item.status === "CANCELLED"
      ? "Este refuerzo ya no hace falta, porque cambió la asignación del curso."
      : `Este examen ya lo liberó ${item.resolvedBy?.displayName ?? "alguien más"}. Actualiza la pantalla para verlo.`,
    "ALREADY_RESOLVED"
  );
}

type Change = { assigneeId?: string | null | undefined; scheduledFor?: Date | null | undefined };

/** Cambia quién lo atiende y cuándo, y les avisa. Regresa qué anotar, o null si quedó igual. */
export function changeReinforcement(input: {
  id: string;
  actorId: string;
  change: Change;
  now: Date;
}): Promise<{ userId: string; summary: string } | null> {
  const { id, actorId, change, now } = input;
  return transaction(async (tx) => {
    // Un doble toque espera aquí, y al leer ya no encuentra nada que cambiar.
    await tx.$queryRaw`SELECT 1 FROM "Reinforcement" WHERE id = ${id} FOR UPDATE`;
    const before = await tx.reinforcement.findUniqueOrThrow({ where: { id }, select: caseSelect });
    if (before.status !== "PENDING") {
      throw resolvedError(before);
    }
    const { assigneeId = before.assigneeId, scheduledFor = before.scheduledFor } = change;
    const reassigned = assigneeId !== before.assigneeId;
    const moved = scheduledFor?.getTime() !== before.scheduledFor?.getTime();
    if (!reassigned && !moved) {
      return null;
    }
    // Lo que ya estaba no se vuelve a revisar: una cita de ayer no impide cambiar al responsable.
    if (moved && scheduledFor) {
      assertSoon(scheduledFor, now);
    }
    const assignee = reassigned && assigneeId ? await findAssignee(tx, before, assigneeId) : personRefOrNull(assigneeId ? before.assignee : null);
    await tx.reinforcement.update({ where: { id }, data: { assigneeId, scheduledFor } });

    const person = before.user.displayName;
    const course = before.course.title;
    const when = scheduledFor ? formatDateTime(scheduledFor) : null;
    if (moved) {
      await notify(tx, {
        userIds: [before.userId],
        kind: "REINFORCEMENT",
        title: `Tu refuerzo de ${course}`,
        body: when
          ? sentence(`${assignee ? `Lo vas a ver con ${assignee.name}` : "Es"} el ${when}`)
          : "Se quitó la fecha que tenía. Te avisamos cuando haya una nueva.",
        href: `/cursos/${before.courseId}`,
        push: true,
        now
      });
    }
    if (assignee && assignee.id !== actorId) {
      const topics = readTopics(before.topics).map((topic) => topic.topic);
      const date = when ? sentence(`Quedó para el ${when}`) : "";
      await notify(tx, {
        userIds: [assignee.id],
        kind: "REINFORCEMENT",
        title: reassigned ? `Te toca reforzar a ${person}` : `Refuerzo de ${person}`,
        body: reassigned
          ? [`Reprobó ${course}.`, topics.length > 0 ? `Falló en ${listText(topics, 4)}.` : "", date].filter(Boolean).join(" ")
          : date || "Se quedó sin fecha.",
        href: `/gestion/refuerzos/${id}`,
        push: true,
        now
      });
    }

    const nameOf = (staff: { name: string } | null) => staff?.name ?? "nadie";
    const dateOf = (date: Date | null) => (date ? formatDateTime(date) : "sin fecha");
    const changes = changed([
      { label: "Fecha", before: dateOf(before.scheduledFor), after: dateOf(scheduledFor) },
      { label: "Responsable", before: nameOf(personRefOrNull(before.assignee)), after: nameOf(assignee) }
    ]);
    return { userId: before.userId, summary: `Cambió el refuerzo de ${person} en "${course}". ${changesText(changes)}` };
  });
}

function assertSoon(date: Date, now: Date): void {
  if (date < startOfLocalDay(now)) {
    throw badRequest("Esa fecha ya pasó. Elige una de hoy en adelante.", { scheduledFor: "Elige de hoy en adelante." });
  }
  if (date > endOfLocalDay(now, 365)) {
    throw badRequest("Esa fecha está muy lejos. Revisa el año.", { scheduledFor: "Revisa el año." });
  }
}

async function findAssignee(tx: Db, item: { courseId: string; userId: string }, assigneeId: string) {
  const staff = await reinforcementStaff(tx, { courseId: item.courseId, personId: item.userId });
  const assignee = staff.find((person) => person.id === assigneeId);
  if (!assignee) {
    throw badRequest("Esa persona no puede atender este refuerzo. Elige a alguien de la lista.", {
      assigneeId: "Elige a alguien de la lista."
    });
  }
  return assignee;
}

/** Por qué no hace falta, o no sirve, abrirle otro intento. */
const NOT_SPENT: Record<Exclude<ExamState, "NO_ATTEMPTS">, string> = {
  READY: "Todavía le quedan intentos. No hace falta abrirle otro.",
  IN_PROGRESS: "Está presentando el examen en este momento. Espera a que termine.",
  PASSED: "Ya aprobó este examen.",
  REINFORCEMENT: "Este examen espera un refuerzo. Libéralo desde ahí, para que quede registrado cómo lo reforzaron.",
  LOCKED_COURSE: "Todavía no puede presentarlo: primero tiene que terminar otro curso.",
  LOCKED_LESSONS: "Todavía no puede presentarlo: primero tiene que terminar sus clases.",
  LOCKED_SESSION: "Todavía no puede presentarlo: primero registra su capacitación en sitio.",
  PAUSED: "Su curso está en pausa. Reactívalo y después ábrele el intento.",
  UNAVAILABLE: "Este examen no está disponible por ahora para esa persona."
};

/** Se le acabaron los intentos sin que el examen se cerrara: le abre uno más y le avisa. */
export function openOneMore(input: { userId: string; quizId: string; notes: string | null; actorId: string; now: Date }): Promise<void> {
  const { userId, quizId, notes, actorId, now } = input;
  return transaction(async (tx) => {
    await takeExamTurn(tx, userId, quizId);
    const card = await examCard(tx, { userId, quizId });
    if (!card) {
      throw notFound("Este examen ya no está publicado.");
    }
    if (card.state !== "NO_ATTEMPTS") {
      throw conflict(NOT_SPENT[card.state], card.state);
    }
    const last = await tx.quizAttempt.findUniqueOrThrow({
      where: { id: card.lastAttemptId! },
      select: {
        id: true,
        cycle: true,
        topicScores: true,
        reinforcement: { select: { id: true } },
        quiz: { select: { title: true, courseId: true, course: { select: { title: true } } } }
      }
    });
    const { title: quizTitle, courseId, course } = last.quiz;
    await tx.reinforcement.create({
      data: {
        userId,
        courseId,
        quizId,
        cycle: last.cycle,
        attemptId: last.reinforcement ? null : last.id,
        topics: weakTopics(readTopics(last.topicScores)),
        status: "RELEASED",
        notes,
        createdAt: now,
        resolvedAt: now,
        resolvedById: actorId
      }
    });
    await examReleased(tx, { userId, courseId, courseTitle: course.title, quizTitle, now });
  });
}
