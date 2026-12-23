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

/** Regresa "LATER" si no hubo señal y quedó guardada para después. */
export async function completeLesson(id: string): Promise<LessonCompleted | "LATER"> {
  try {
    return await api.post<LessonCompleted>(`/lessons/${id}/complete`);
  } catch (error) {
    if (error instanceof ApiProblem && error.offline) {
      save([...new Set([...pending.get(), id])]);
      return "LATER";
    }
    throw error;
  }
}

let sending = false;
async function flush() {
  if (sending) {
    return;
  }
  sending = true;
  let sent = 0;
  try {
    while (pending.get().length > 0) {
      const [id, ...rest] = pending.get();
      try {
        await api.post(`/lessons/${id}/complete`);
        sent += 1;
      } catch (error) {
        if (error instanceof ApiProblem && (error.offline || error.status >= 500 || error.status === 401)) {
          return;
        }
        // Ya no se puede contar (quitaron la clase o el curso): se deja ir.
      }
      save(rest);
    }
  } finally {
    sending = false;
    if (sent > 0) {
      toast.ok(sent === 1 ? "Ya quedó guardada la clase que terminaste sin señal." : `Ya quedaron guardadas ${plural(sent, "clase", "clases")} que terminaste sin señal.`);
      refresh("/me/", "/courses/", "/lessons/");
    }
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
  return whenBackOnline(() => void flush());
}
