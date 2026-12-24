"use client";

/**
 * La copia de un examen en el teléfono: sus preguntas y todo lo contestado. Con ella se sigue
 * donde iba después de recargar, de apagar el teléfono o de que se venza la sesión.
 *
 * Va en dos partes: las preguntas pesan y se escriben una vez, el avance se escribe con cada
 * respuesta. No se borra al salir de la cuenta, porque puede traer respuestas que todavía no
 * llegan a TSC. Lleva el nombre de su dueño, y a nadie más se le enseña.
 */
import type { ExamAnswer, ExamAttempt } from "@/lib/contract";
import { EXAM_KEY } from "@/lib/pending-exam";
import { isAnswered } from "@/parts/question";

/** Una respuesta, cuándo se dio y si ya llegó a TSC. */
export type Kept = { answer: ExamAnswer; at: number; sent: boolean };
export type Answers = Record<string, Kept>;

export type Progress = {
  answers: Answers;
  /** La pregunta que tenía enfrente. */
  current: string;
  /** Las que marcó para revisar. */
  flagged: string[];
  /** Cuántas veces salió de la app. */
  leftCount: number;
  /** Ya se le dijo que TSC ve cuántas veces sale. */
  told: boolean;
  /** Ya dijo que entrega. Falta que llegue. */
  handedIn: boolean;
  /** Cuánto le lleva la hora de TSC a la del teléfono, en milisegundos. */
  drift: number;
  /** Última vez que TSC contestó, con la hora del teléfono. */
  seenAt: number;
};
export type Draft = { userId: string; paper: ExamAttempt; progress: Progress };

const PROGRESS = "tsc_avance_";
const LATE = "tsc_tarde_";
const OLD_MS = 30 * 86_400_000;

export const progressKey = (attemptId: string) => PROGRESS + attemptId;

/** Hay teléfonos sin espacio y navegadores que no dejan guardar: el examen sigue igual, con señal. */
function attempt<T>(work: () => T): T | null {
  try {
    return work();
  } catch {
    return null;
  }
}
const write = (key: string, value: unknown) => attempt(() => (localStorage.setItem(key, JSON.stringify(value)), true)) ?? false;
const read = (key: string): unknown => attempt(() => JSON.parse(localStorage.getItem(key) ?? "null"));

/** Un examen que acaba de llegar de TSC, listo para contestarse. */
export function newDraft(userId: string, paper: ExamAttempt): Draft {
  const now = Date.now();
  const answers = mergeRemote({}, paper.answers);
  const next = paper.questions.find((question) => !isAnswered(question, answers[question.id]?.answer)) ?? paper.questions[0];
  return {
    userId,
    paper,
    progress: {
      answers,
      current: next?.id ?? "",
      flagged: [],
      leftCount: 0,
      told: false,
      handedIn: false,
      drift: Date.parse(paper.serverNow) - now,
      seenAt: now
    }
  };
}

/** Lo escribe completo y quita las copias que ya no sirven. */
export function keepDraft(draft: Draft): Draft {
  for (const other of allDrafts()) {
    const replaced = other.userId === draft.userId && other.paper.quizId === draft.paper.quizId && other.paper.id !== draft.paper.id;
    if (replaced || Date.now() - Date.parse(other.paper.startedAt) > OLD_MS) {
      dropDraft(other.paper.id);
    }
  }
  write(EXAM_KEY + draft.paper.id, { userId: draft.userId, paper: draft.paper });
  keepProgress(draft.paper.id, draft.progress);
  return draft;
}

/** Falso: este teléfono no dejó guardarlo. */
export const keepProgress = (attemptId: string, progress: Progress): boolean => write(progressKey(attemptId), progress);

export function readProgress(attemptId: string): Progress | null {
  const saved = read(progressKey(attemptId)) as Progress | null;
  return saved?.answers && saved.flagged ? saved : null;
}

export function dropDraft(attemptId: string) {
  attempt(() => {
    localStorage.removeItem(EXAM_KEY + attemptId);
    localStorage.removeItem(progressKey(attemptId));
  });
}

/** El examen que esa persona dejó empezado en este teléfono. */
export const findDraft = (userId: string, quizId: string): Draft | null =>
  allDrafts()
    .filter((draft) => draft.userId === userId && draft.paper.quizId === quizId)
    .sort((a, b) => b.paper.startedAt.localeCompare(a.paper.startedAt))[0] ?? null;

/** Los de esa persona con algo que todavía no llega a TSC. */
export const unsentDrafts = (userId: string): Draft[] =>
  allDrafts().filter(
    (draft) => draft.userId === userId && (draft.progress.handedIn || Object.values(draft.progress.answers).some((kept) => !kept.sent))
  );

function allDrafts(): Draft[] {
  const keys = attempt(() => Object.keys(localStorage)) ?? [];
  return keys.flatMap((key) => {
    const saved = key.startsWith(EXAM_KEY) ? (read(key) as Omit<Draft, "progress"> | null) : null;
    const progress = saved?.paper?.questions ? readProgress(saved.paper.id) : null;
    return saved && progress ? [{ ...saved, progress }] : [];
  });
}

// ---------------------------------------------------------------------------
// Juntar
// ---------------------------------------------------------------------------

/** Lo de dos pestañas: de cada pregunta queda la respuesta más reciente. */
export function mergeTabs(mine: Progress, other: Progress): Progress {
  const answers = { ...mine.answers };
  for (const [id, theirs] of Object.entries(other.answers)) {
    const own = answers[id];
    if (!own || theirs.at > own.at || (theirs.at === own.at && theirs.sent)) {
      answers[id] = theirs;
    }
  }
  return { ...mine, answers, leftCount: Math.max(mine.leftCount, other.leftCount), told: mine.told || other.told };
}

const isBlank = ({ selectedOptionIds, text, texts, matches }: ExamAnswer) =>
  !selectedOptionIds?.length && !text?.trim() && !texts?.some((item) => item.trim()) && !matches?.length;

/**
 * Lo de este teléfono con lo que tiene TSC, que pudo cambiar desde otro aparato. Lo que aquí
 * espera mandarse, manda. Una respuesta nunca se quita: si a TSC le falta, se le manda otra vez.
 */
export function mergeRemote(mine: Answers, remote: ExamAnswer[]): Answers {
  const known = new Map(remote.map((answer) => [answer.questionId, answer]));
  const merged = { ...mine };
  for (const [id, kept] of Object.entries(mine)) {
    const theirs = known.get(id);
    known.delete(id);
    if (kept.sent) {
      merged[id] = { answer: theirs ?? kept.answer, at: kept.at + 1, sent: Boolean(theirs) || isBlank(kept.answer) };
    }
  }
  for (const [id, answer] of known) {
    merged[id] = { answer, at: 0, sent: true };
  }
  return merged;
}

/** Marca como recibidas las que se mandaron, salvo la que cambió mientras iban en camino. */
export const markSent = (now: Answers, sent: Answers): Answers =>
  Object.fromEntries(Object.entries(now).map(([id, kept]) => [id, kept.at === sent[id]?.at ? { ...kept, sent: true } : kept]));

// ---------------------------------------------------------------------------
// Lo que no alcanzó a llegar
// ---------------------------------------------------------------------------

/** Cuántas tenía contestadas el teléfono al cerrarse el examen. El resultado explica la diferencia. */
export const noteAnswered = (attemptId: string, answered: number) => write(LATE + attemptId, answered);
export function answeredHere(attemptId: string): number {
  const saved = read(LATE + attemptId);
  return typeof saved === "number" ? saved : 0;
}
