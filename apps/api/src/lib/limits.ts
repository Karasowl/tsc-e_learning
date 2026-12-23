/**
 * Freno a quien adivina contraseñas o enlaces.
 *
 * Solo cuenta lo que falla. En un servicio varias personas entran desde el mismo
 * teléfono y la misma red, y no se les puede cerrar la puerta por entrar bien. Vive en
 * memoria: al reiniciar la API se empieza de cero.
 */
import { HttpError } from "./http.js";
import { plural } from "./text.js";

type Counter = { failures: number; resetAt: number };

export class AttemptLimiter {
  private readonly counters = new Map<string, Counter>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number
  ) {}

  /** Lanza un 429 si esa clave ya falló demasiado. */
  assertAllowed(key: string, now = Date.now()): void {
    const counter = this.counters.get(key);
    if (!counter || counter.resetAt <= now || counter.failures < this.max) {
      return;
    }
    const minutes = Math.max(1, Math.ceil((counter.resetAt - now) / 60_000));
    throw new HttpError(429, `Hiciste muchos intentos seguidos. Espera ${plural(minutes, "minuto", "minutos")} y vuelve a probar.`, {
      code: "TOO_MANY"
    });
  }

  fail(key: string, now = Date.now()): void {
    const counter = this.counters.get(key);
    if (counter && counter.resetAt > now) {
      counter.failures += 1;
      return;
    }
    if (this.counters.size >= 10_000) {
      this.sweep(now);
    }
    this.counters.set(key, { failures: 1, resetAt: now + this.windowMs });
  }

  clear(key: string): void {
    this.counters.delete(key);
  }

  private sweep(now: number): void {
    for (const [key, counter] of this.counters) {
      if (counter.resetAt <= now) {
        this.counters.delete(key);
      }
    }
    // Si aun así está lleno, se van los más viejos.
    for (const key of this.counters.keys()) {
      if (this.counters.size < 9_000) {
        break;
      }
      this.counters.delete(key);
    }
  }
}
