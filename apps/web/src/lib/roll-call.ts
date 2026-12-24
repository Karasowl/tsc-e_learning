"use client";

/**
 * Asistencia de una capacitación en sitio. Cada toque se guarda primero en el teléfono y de ahí
 * se manda: pasar lista con mala señal no pierde a nadie. Lo que no alcanzó a salir se manda solo
 * cuando vuelve la señal, aunque ya se haya cerrado esa pantalla o la app.
 */
import { createStore } from "@/ui/store";
import { toast } from "@/ui/toast";
import { api, ApiProblem } from "./api";
import { whenBackOnline } from "./connection";
import type { AttendanceInput, PersonRef, SessionDetail } from "./contract";
import { fill, refresh } from "./data";
import { currentUserId } from "./session";

/** Cómo quedó una persona en la lista. */
export type Mark = {
  person: PersonRef & { employeeCode: string | null };
  attended: boolean | null;
  practiceOk: boolean | null;
  notes: string | null;
  /** Por qué no se aceptó. Esta ya no se manda sola: alguien tiene que verla. */
  problem?: string;
};
/** Por persona, lo que todavía no llega a TSC. */
export type Marks = Record<string, Mark>;
type Book = Record<string, Marks>;

const NONE: Marks = {};
const PATIENCE_MS = 15_000;
const RETRY_MS = 15_000;

/** Cada quien tiene las suyas: en un teléfono compartido no se pisan. */
const keyOf = (userId: string) => `tsc_lista_${userId}`;
export const sessionPath = (sessionId: string) => `/sessions/${sessionId}`;

const book = createStore<Book>({});
/** La última vez no salió: se quedó en el teléfono y se va a intentar otra vez. */
const waiting = createStore(false);

const countIn = (value: Book) => Object.values(value).reduce((total, marks) => total + Object.keys(marks).length, 0);
export const usePendingMarks = (sessionId: string): Marks => book.use()[sessionId] ?? NONE;
export const pendingMarks = (sessionId: string): Marks => book.get()[sessionId] ?? NONE;
export const usePendingMarkCount = () => countIn(book.use());
export const pendingMarkCount = () => countIn(book.get());
export const useMarksWaiting = waiting.use;

function save(next: Book) {
  const left = Object.fromEntries(Object.entries(next).filter(([, marks]) => Object.keys(marks).length > 0));
  book.set(left);
  try {
    const userId = currentUserId();
    if (userId && Object.keys(left).length > 0) {
      localStorage.setItem(keyOf(userId), JSON.stringify(left));
    } else if (userId) {
      localStorage.removeItem(keyOf(userId));
    }
  } catch {
    // Sin espacio para guardar: se quedan en memoria mientras la app esté abierta.
  }
}

/** Cambia las marcas enviadas que nadie haya vuelto a tocar. Con null, se quitan. */
function settle(sessionId: string, sent: Mark[], change: (mark: Mark) => Mark | null) {
  const marks = Object.entries(pendingMarks(sessionId)).flatMap(([id, mark]) => {
    const next = sent.includes(mark) ? change(mark) : mark;
    return next ? [[id, next] as const] : [];
  });
  save({ ...book.get(), [sessionId]: Object.fromEntries(marks) });
}

/** Marca a una o varias personas. Se ve al momento y se manda en cuanto se puede. */
export function markAttendance(sessionId: string, marks: Mark[]) {
  save({ ...book.get(), [sessionId]: { ...pendingMarks(sessionId), ...Object.fromEntries(marks.map((mark) => [mark.person.id, mark])) } });
  void sendMarks();
}

/** Vuelve a mandar lo que no se aceptó. */
export function retryMarks(sessionId: string) {
  const refused = Object.values(pendingMarks(sessionId)).filter((mark) => mark.problem !== undefined);
  settle(sessionId, refused, ({ problem: _problem, ...mark }) => mark);
  void sendMarks();
}

/** Olvida lo que no se aceptó. */
export function dropRefusedMarks(sessionId: string) {
  settle(sessionId, Object.values(pendingMarks(sessionId)).filter((mark) => mark.problem !== undefined), () => null);
}

const toInput = ({ person, attended, practiceOk, notes }: Mark): AttendanceInput => ({ userId: person.id, attended, practiceOk, notes });

let retry: ReturnType<typeof setTimeout> | undefined;
let sending: Promise<void> | null = null;
/** Manda lo que falta. Si ya se está mandando, espera a que acabe. */
export const sendMarks = () =>
  (sending ??= sendAll().finally(() => {
    sending = null;
  }));

/** Lo siguiente por mandar: todo lo de una sesión junto. */
function nextBatch(oneByOne: Set<string>): { sessionId: string; marks: Mark[] } | null {
  for (const [sessionId, all] of Object.entries(book.get())) {
    const marks = Object.values(all).filter((mark) => mark.problem === undefined);
    if (marks.length > 0) {
      return { sessionId, marks: oneByOne.has(sessionId) ? marks.slice(0, 1) : marks };
    }
  }
  return null;
}

async function sendAll() {
  clearTimeout(retry);
  const oneByOne = new Set<string>();
  let sent = 0;
  for (let batch = nextBatch(oneByOne); batch; batch = nextBatch(oneByOne)) {
    const { sessionId, marks } = batch;
    try {
      const saved = await api.put<SessionDetail>(`${sessionPath(sessionId)}/attendance`, { items: marks.map(toInput) }, { timeoutMs: PATIENCE_MS });
      // Primero lo guardado y después se suelta lo del teléfono: así nadie ve su marca borrarse un momento.
      fill(sessionPath(sessionId), saved);
      settle(sessionId, marks, () => null);
      sent += marks.length;
    } catch (error) {
      const refused = error instanceof ApiProblem && !error.offline && error.status < 500 && error.status !== 401 && error.status !== 429;
      if (!refused) {
        waiting.set(true);
        retry = setTimeout(() => void sendMarks(), RETRY_MS);
        return;
      }
      if ((error.status === 400 || error.status === 403) && marks.length > 1) {
        // Una persona que no se puede agregar no detiene a las demás.
        oneByOne.add(sessionId);
      } else {
        settle(sessionId, marks, (mark) => ({ ...mark, problem: error.message }));
      }
    }
  }
  if (sent > 0) {
    refresh("/sessions?");
    if (waiting.get()) {
      toast.ok("Volvió la señal. Ya quedó guardada la asistencia que marcaste.");
    }
  }
  waiting.set(false);
}

function readBook(userId: string): Book {
  try {
    const saved = JSON.parse(localStorage.getItem(keyOf(userId)) ?? "null") as Record<string, Record<string, Partial<Mark>>> | null;
    const whole = (mark: Partial<Mark>): mark is Mark => typeof mark.person?.id === "string";
    return Object.fromEntries(
      Object.entries(saved ?? {}).map(([sessionId, marks]) => [
        sessionId,
        Object.fromEntries(Object.entries(marks).flatMap(([id, mark]) => (whole(mark) ? [[id, mark]] : [])))
      ])
    );
  } catch {
    // Lo guardado no se entiende: se empieza de cero.
    return {};
  }
}

/** Al entrar: retoma lo que haya quedado de esta persona. */
export function startRollCall(userId: string) {
  book.set(readBook(userId));
  void sendMarks();
  const stop = whenBackOnline(() => void sendMarks());
  return () => {
    clearTimeout(retry);
    stop();
  };
}
