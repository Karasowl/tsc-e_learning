"use client";

/**
 * Clases terminadas sin señal. Se guardan en el teléfono y se mandan solas cuando regresa.
 * El examen no pasa por aquí: cuida sus respuestas por su cuenta (screens/exam).
 */
import { createStore } from "@/ui/store";
import { toast } from "@/ui/toast";
import { api, ApiProblem } from "./api";
import { whenBackOnline } from "./connection";
import type { LessonCompleted } from "./contract";
import { refresh } from "./data";
import { plural } from "./format";
import { currentUserId } from "./session";

/** Cada quien tiene los suyos: en un teléfono compartido no se pisan. */
const keyOf = (userId: string) => `tsc_pendientes_${userId}`;

const pending = createStore<string[]>([]);
/** Clases terminadas que todavía no llegan a TSC. */
export const usePendingLessons = pending.use;
export const pendingLessons = pending.get;

function save(lessons: string[]) {
  pending.set(lessons);
  try {
    const userId = currentUserId();
    if (userId && lessons.length > 0) {
      localStorage.setItem(keyOf(userId), JSON.stringify(lessons));
    } else if (userId) {
      localStorage.removeItem(keyOf(userId));
    }
  } catch {
    // Sin espacio para guardar: se queda en memoria mientras la app esté abierta.
  }
}

/** Con la señal muy lenta es mejor seguir y mandarla después que dejar a alguien esperando. */
const PATIENCE_MS = 12_000;
const RETRY_MS = 20_000;
const send = (id: string) => api.post<LessonCompleted>(`/lessons/${id}/complete`, {}, { timeoutMs: PATIENCE_MS });

/** Regresa "LATER" si no hubo señal y quedó guardada para después. */
export async function completeLesson(id: string): Promise<LessonCompleted | "LATER"> {
  // Las que ya esperaban van primero: la API no acepta una clase si todavía no sabe de la anterior.
  await flush();
  if (pending.get().length === 0) {
    try {
      return await send(id);
    } catch (error) {
      if (!(error instanceof ApiProblem && error.offline)) {
        throw error;
      }
    }
  }
  save([...new Set([...pending.get(), id])]);
  tryLater();
  return "LATER";
}

let retry: ReturnType<typeof setTimeout> | undefined;
/** Con la señal muy lenta nadie avisa que volvió: se insiste cada tanto. */
function tryLater() {
  clearTimeout(retry);
  retry = setTimeout(() => void flush(), RETRY_MS);
}

let sending: Promise<void> | null = null;
/** Manda lo que falta, en orden. Si ya se está mandando, espera a que acabe. */
const flush = () =>
  (sending ??= sendAll().finally(() => {
    sending = null;
  }));

async function sendAll() {
  clearTimeout(retry);
  let sent = 0;
  for (let id = pending.get()[0]; id !== undefined; id = pending.get()[0]) {
    const current = id;
    try {
      await send(current);
      sent += 1;
    } catch (error) {
      if (error instanceof ApiProblem && error.status === 401) {
        break;
      }
      if (error instanceof ApiProblem && (error.offline || error.status >= 500)) {
        tryLater();
        break;
      }
      // Ya no se puede contar (quitaron la clase o el curso): se deja ir.
    }
    save(pending.get().filter((item) => item !== current));
  }
  if (sent > 0) {
    toast.ok(sent === 1 ? "Ya quedó guardada la clase que terminaste sin señal." : `Ya quedaron guardadas ${plural(sent, "clase", "clases")} que terminaste sin señal.`);
    refresh("/me/", "/courses/", "/lessons/");
  }
}

/** Al entrar: retoma lo que haya quedado de esta persona. */
export function startOutbox(userId: string) {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyOf(userId)) ?? "[]");
    pending.set(Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : []);
  } catch {
    pending.set([]);
  }
  void flush();
  const stop = whenBackOnline(() => void flush());
  return () => {
    clearTimeout(retry);
    stop();
  };
}
