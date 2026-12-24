"use client";

/**
 * Lo que alguien contestó o entregó sin señal se manda al abrir la app, aunque no regrese a su
 * examen. Aquí solo se mira si hay algo: el resto (screens/exam) se trae si hace falta.
 */

/** Con qué empieza la llave de cada examen guardado en el teléfono. */
export const EXAM_KEY = "tsc_examen_";

export function sendPendingExams(userId: string) {
  let found = false;
  try {
    found = Object.keys(localStorage).some((key) => key.startsWith(EXAM_KEY));
  } catch {
    // Este navegador no deja guardar nada: no hay qué mandar.
  }
  if (found) {
    import("../screens/exam/sheet").then(
      ({ sendPending }) => sendPending(userId),
      () => {} // Sin señal para traerlo: se manda la próxima vez que abra la app.
    );
  }
}
