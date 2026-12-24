"use client";

/**
 * Los exámenes que quedaron en el teléfono. Lo que alguien contestó o entregó sin señal se manda
 * al abrir la app, aunque no regrese a su examen. Lo que ya llegó completo a TSC no se le deja a
 * quien use el teléfono después. Aquí solo se mira qué hay: el resto (screens/exam) se trae si
 * hace falta.
 */
import { currentUserId, onSessionEnd } from "./session";

/** Con qué empieza la llave de cada examen guardado: sus preguntas y lo contestado. */
export const EXAM_KEY = "tsc_examen_";
export const PROGRESS_KEY = "tsc_avance_";

/** Le falta llegar a TSC alguna respuesta o la entrega. */
export const isUnsent = (progress: { handedIn: boolean; answers: Record<string, { sent: boolean }> }) =>
  progress.handedIn || Object.values(progress.answers).some((kept) => !kept.sent);

function storedKeys(): string[] {
  try {
    return Object.keys(localStorage);
  } catch {
    // Este navegador no deja guardar nada.
    return [];
  }
}

/** De quién es cada uno y si ya llegó completo. Sin dueño: le falta una de sus dos partes o no se entiende. */
function storedExams(): Array<{ id: string; owner: string | null; unsent: boolean }> {
  const ids = storedKeys().flatMap((key) => [EXAM_KEY, PROGRESS_KEY].flatMap((start) => (key.startsWith(start) ? [key.slice(start.length)] : [])));
  return [...new Set(ids)].map((id) => {
    try {
      const { userId } = JSON.parse(localStorage.getItem(EXAM_KEY + id) ?? "") as { userId: string };
      return { id, owner: userId, unsent: isUnsent(JSON.parse(localStorage.getItem(PROGRESS_KEY + id) ?? "")) };
    } catch {
      return { id, owner: null, unsent: false };
    }
  });
}

/** Cuántos exámenes de quien está usando la app traen algo que todavía no llega a TSC. */
export const unsentExams = () => storedExams().filter((exam) => exam.owner === currentUserId() && exam.unsent).length;

/** Quita los que ya llegaron completos. Los de `keep` se quedan, para que siga donde iba. */
function forgetSent(keep?: string) {
  for (const { id, owner, unsent } of storedExams()) {
    if (!unsent && (owner === null || owner !== keep)) {
      localStorage.removeItem(EXAM_KEY + id);
      localStorage.removeItem(PROGRESS_KEY + id);
    }
  }
}

if (typeof window !== "undefined") {
  onSessionEnd((wasShared) => {
    if (wasShared) {
      forgetSent();
    }
  });
}

export function sendPendingExams(userId: string) {
  forgetSent(userId);
  if (storedKeys().some((key) => key.startsWith(EXAM_KEY))) {
    import("../screens/exam/sheet").then(
      ({ sendPending }) => sendPending(userId),
      () => {} // Sin señal para traerlo: se manda la próxima vez que abra la app.
    );
  }
}
