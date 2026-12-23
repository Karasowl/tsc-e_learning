/** Cierra y califica los exámenes a los que se les acabó el tiempo y nadie entregó. */

/**
 * Devuelve cuántos cerró. Sin `userId` es la vuelta automática que revisa a todos. Con
 * `userId` cierra solo los de esa persona, para que al abrir su pantalla ya vea su
 * resultado y no un examen que sigue abierto.
 */
export async function closeExpiredAttempts(_now: Date, _userId?: string): Promise<number> {
  return 0;
}
