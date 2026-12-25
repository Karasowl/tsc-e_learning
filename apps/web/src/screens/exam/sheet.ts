"use client";

/**
 * Un examen que se está presentando: lo contestado, el reloj y lo que se le manda a TSC.
 *
 * Cada respuesta se escribe primero en el teléfono y luego se manda, siempre la hoja completa.
 * Vive fuera de la pantalla: si la persona se va a otra parte de la app, lo que falte se sigue
 * mandando. La hora y la última palabra son de TSC.
 */
import { api, fileUrl, type ApiProblem } from "@/lib/api";
import type { ExamAnswer, ExamAttempt, ExamResult, SavedAnswers } from "@/lib/contract";
import { fill, refresh } from "@/lib/data";
import { navigate } from "@/lib/router";
import { currentUserId } from "@/lib/session";
import { isAnswered } from "@/parts/question";
import { createStore } from "@/ui/store";
import { toast } from "@/ui/toast";
import { timeWarner, tscClock } from "./clock";
import {
  dropDraft,
  findDraft,
  keepDraft,
  keepProgress,
  markSent,
  mergeRemote,
  mergeTabs,
  newDraft,
  noteAnswered,
  progressKey,
  readProgress,
  unsentDrafts,
  type Answers,
  type Draft,
  type Progress
} from "./draft";
import { watchPresence } from "./presence";
import { sendQueue } from "./queue";

export type SheetState = {
  paper: ExamAttempt;
  progress: Progress;
  /** Falso: este teléfono no deja guardar nada. Solo vale lo que llega a TSC. */
  kept: boolean;
  /** Por qué no llega lo último. Se insiste solo. */
  problem: ApiProblem | null;
  timeUp: boolean;
  /** Ya no se puede seguir. closed: hay resultado. Un problema: el intento ya no vale. */
  ending: "closed" | ApiProblem | null;
};

/** Lo que se escribe se manda al hacer una pausa. Lo que se escoge, de inmediato. */
const PAUSE_MS = 600;
const TIMEOUT_MS = 15_000;
/** Con más tiempo sin saber de TSC, primero se le pregunta en qué va el examen. */
const STALE_MS = 30_000;

export type Sheet = ReturnType<typeof createSheet>;
const sheets = new Map<string, Sheet>();
const liveSheet = (userId: string, quizId: string) => [...sheets.values()].find((sheet) => sheet.userId === userId && sheet.quizId === quizId);

/** El examen que esa persona dejó empezado en este teléfono. */
export function findSheet(userId: string, quizId: string): Sheet | null {
  const live = liveSheet(userId, quizId);
  const draft = live ? null : findDraft(userId, quizId);
  return live ?? (draft ? openSheet(draft) : null);
}

/** Un intento que acaba de llegar de TSC. Si había otro de ese examen, ya no cuenta. */
export function startSheet(userId: string, paper: ExamAttempt): Sheet {
  const live = liveSheet(userId, paper.quizId);
  if (live?.id === paper.id) {
    return live;
  }
  live?.stop();
  return openSheet(keepDraft(newDraft(userId, paper)));
}

/** Lo de esa persona que no ha llegado a TSC, aunque no esté viendo su examen. */
export function sendPending(userId: string) {
  for (const draft of unsentDrafts(userId)) {
    (sheets.get(draft.paper.id) ?? openSheet(draft)).catchUp();
  }
}

function openSheet(draft: Draft): Sheet {
  const sheet = createSheet(draft);
  sheets.set(sheet.id, sheet);
  // Con las imágenes ya en el teléfono, las preguntas se ven completas aunque se vaya la señal.
  for (const { imageUrl } of draft.paper.questions) {
    if (imageUrl) {
      new Image().src = fileUrl(imageUrl);
    }
  }
  return sheet;
}

const pageOf = (answers: Answers) => Object.values(answers).map((kept) => kept.answer);
export const answeredCount = ({ questions }: ExamAttempt, answers: Answers) =>
  questions.filter((question) => isAnswered(question, answers[question.id]?.answer)).length;

function createSheet({ userId, paper: opened, progress: saved }: Draft) {
  const { id, quizId, preview } = opened;
  const path = `/quizzes/attempts/${id}`;
  const clock = tscClock(saved.drift);
  let dueAt = opened.dueAt && Date.parse(opened.dueAt);
  const left = () => (dueAt ? Math.max(0, Math.ceil((dueAt - clock.now()) / 1000)) : null);

  /** Va aparte porque cambia cada segundo. Null: sin límite. */
  const secondsLeft = createStore(left());
  const outOfTime = secondsLeft.get() === 0;
  const state = createStore<SheetState>({ paper: opened, progress: saved, kept: true, problem: null, timeUp: outOfTime, ending: null });
  const patch = (next: Partial<SheetState>) => state.set((now) => ({ ...now, ...next }));

  /** Primero al teléfono, junto con lo que haya contestado en otra pestaña. */
  const save = (next: Partial<Progress>) => {
    const mine = { ...state.get().progress, ...next };
    const stored = readProgress(id);
    const progress = stored ? mergeTabs(mine, stored) : mine;
    patch({ progress, kept: keepProgress(id, progress) });
  };

  // -------------------------------------------------------------------------
  // Mandar
  // -------------------------------------------------------------------------

  /** Falta preguntarle a TSC en qué va este intento. */
  let asking = outOfTime;
  let leftSent = 0;

  /** Cada respuesta de TSC trae la hora: con ella se corrige el reloj. */
  const heard = (answer: Pick<ExamAttempt, "serverNow" | "dueAt">, sentAt: number) => {
    clock.set(answer.serverNow, performance.now() - sentAt);
    dueAt = answer.dueAt && Date.parse(answer.dueAt);
    return { drift: clock.drift(), seenAt: Date.now() };
  };

  const ask = async (signal: AbortSignal) => {
    const sentAt = performance.now();
    const paper = await api.get<ExamAttempt>(path, undefined, { signal, timeoutMs: TIMEOUT_MS });
    asking = false;
    const times = heard(paper, sentAt);
    const { progress } = state.get();
    // Se renueva también la hoja: las direcciones de las imágenes caducan.
    keepDraft({ userId, paper, progress });
    save({ ...times, answers: mergeRemote(progress.answers, paper.answers) });
    // Si el teléfono traía mal la hora y todavía queda tiempo, puede seguir.
    patch({ paper, timeUp: left() === 0 });
  };

  /** Con lo que haya contestado en otra pestaña: lo que se manda es siempre la hoja completa. */
  const latest = () => {
    save({});
    return state.get().progress;
  };

  const put = async (signal: AbortSignal) => {
    const { answers, leftCount } = latest();
    const sentAt = performance.now();
    const receipt = await api.put<SavedAnswers>(`${path}/answers`, { answers: pageOf(answers), leftCount }, { signal, timeoutMs: TIMEOUT_MS });
    leftSent = leftCount;
    save({ ...heard(receipt, sentAt), answers: markSent(state.get().progress.answers, answers) });
  };

  const submit = async (signal: AbortSignal) => {
    const { answers, leftCount } = latest();
    const result = await api.post<ExamResult>(`${path}/submit`, { answers: pageOf(answers), leftCount }, { signal, timeoutMs: TIMEOUT_MS });
    // El resultado queda puesto: se ve aunque la señal se vaya en este momento.
    fill(`${path}/result`, result);
    close(result.answered);
  };

  const queue = sendQueue({
    next(pausing) {
      const { progress, timeUp, ending } = state.get();
      if (ending || currentUserId() !== userId) {
        return null;
      }
      if (progress.handedIn) {
        return submit;
      }
      if (asking) {
        return ask;
      }
      if (timeUp) {
        return submit;
      }
      const news = progress.leftCount > leftSent || Object.values(progress.answers).some((kept) => !kept.sent);
      return news && !pausing ? put : null;
    },
    onSent: () => patch({ problem: null }),
    onFailed(problem) {
      if (problem.code === "FINISHED") {
        const arrived = Object.entries(state.get().progress.answers).filter(([, kept]) => kept.sent);
        close(answeredCount(state.get().paper, Object.fromEntries(arrived)));
        return false;
      }
      if (problem.code === "VOIDED" || problem.code === "NOT_FOUND") {
        end(problem);
        return false;
      }
      patch({ problem });
      // Sin sesión no se insiste: la copia espera a que la persona vuelva a entrar.
      return problem.status !== 401;
    }
  });

  // -------------------------------------------------------------------------
  // Terminar
  // -------------------------------------------------------------------------

  const stop = () => {
    queue.stop();
    sheets.delete(id);
  };
  const end = (ending: SheetState["ending"]) => {
    stop();
    dropDraft(id);
    patch({ ending });
    refresh("/me/", "/courses/", "/quizzes/");
  };
  let watched = false;
  /** `arrived`: cuántas contestadas le llegaron a TSC. Si aquí había más, el resultado lo explica. */
  const close = (arrived: number) => {
    const { paper, progress } = state.get();
    const here = answeredCount(paper, progress.answers);
    if (here > arrived) {
      noteAnswered(id, here);
    }
    end("closed");
    if (!watched && !preview) {
      toast.ok("Tu examen ya se entregó.", { label: "Ver mi resultado", run: () => void navigate(`/resultado/${id}`) });
    }
  };

  // -------------------------------------------------------------------------
  // El tiempo, y salir y volver
  // -------------------------------------------------------------------------

  const warn = timeWarner(opened);
  const tick = () => {
    const seconds = left();
    if (seconds !== secondsLeft.get()) {
      secondsLeft.set(seconds);
    }
    if (seconds === null || state.get().timeUp || state.get().ending) {
      return;
    }
    if (seconds > 0) {
      return warn(seconds);
    }
    // Con la hora en duda, primero se confirma que de verdad se acabó.
    asking ||= !clock.isSure();
    patch({ timeUp: true });
    queue.hurry();
  };

  /** Salió de la pantalla del examen. En una vista previa da igual. */
  const countLeave = (told: boolean) => {
    if (!preview && !state.get().ending) {
      const { progress } = state.get();
      save({ leftCount: progress.leftCount + 1, told: progress.told || told });
    }
    queue.send();
  };
  const catchUp = () => {
    asking ||= Date.now() - state.get().progress.seenAt > STALE_MS;
    tick();
    queue.send();
  };
  /** Deja correr el reloj. Regresa cómo pararlo. */
  const run = () => {
    const timer = setInterval(tick, 500);
    catchUp();
    return () => clearInterval(timer);
  };

  return {
    id,
    userId,
    quizId,
    use: state.use,
    useSecondsLeft: secondsLeft.use,
    stop,
    catchUp,
    run,
    /** Mientras la persona está en el examen: el reloj, y si sale y vuelve. Regresa cómo dejar de atender. */
    watch() {
      watched = true;
      // En un teléfono compartido la copia se quita al salir. Quien regresa la vuelve a dejar completa.
      const { paper, progress } = state.get();
      keepDraft({ userId, paper, progress });
      const stopClock = run();
      const stopPresence = watchPresence({
        key: progressKey(id),
        onLeave: () => countLeave(false),
        onReturn() {
          catchUp();
          const { told, leftCount } = state.get().progress;
          if (!told && leftCount > 0) {
            save({ told: true });
            toast.info("Tus respuestas siguen aquí. TSC ve cuántas veces sales del examen.");
          }
        },
        onOtherTab(gone) {
          const other = gone ? null : readProgress(id);
          if (other) {
            patch({ progress: mergeTabs(state.get().progress, other) });
          }
          asking ||= gone;
          queue.send(PAUSE_MS);
        }
      });
      return () => {
        watched = false;
        stopClock();
        stopPresence();
      };
    },
    /** Se fue a otra pantalla, ya avisado de que TSC lo ve. */
    leave: () => countLeave(true),
    answer(answer: ExamAnswer) {
      const { progress, timeUp, ending } = state.get();
      if (timeUp || ending || progress.handedIn) {
        return;
      }
      const at = Math.max(Date.now(), (progress.answers[answer.questionId]?.at ?? 0) + 1);
      save({ answers: { ...progress.answers, [answer.questionId]: { answer, at, sent: false } } });
      queue.send(answer.text !== undefined || answer.texts ? PAUSE_MS : 0);
    },
    go: (questionId: string) => save({ current: questionId }),
    flag(questionId: string) {
      const { flagged } = state.get().progress;
      save({ flagged: flagged.includes(questionId) ? flagged.filter((item) => item !== questionId) : [...flagged, questionId] });
    },
    handIn() {
      if (!state.get().progress.handedIn) {
        save({ handedIn: true });
        queue.hurry();
      }
    },
    /** La entrega no ha llegado y prefiere seguir contestando. */
    resume() {
      save({ handedIn: false });
      // Pudo haber llegado y perderse la respuesta: se pregunta antes de seguir.
      asking = true;
      queue.hurry();
    },
    tryNow: queue.hurry
  };
}
