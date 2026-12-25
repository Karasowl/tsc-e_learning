/**
 * Freno a quien adivina contraseñas o enlaces.
 *
 * Solo cuenta lo que falla. En un servicio varias personas entran desde el mismo
 * teléfono y la misma red, y no se les puede cerrar la puerta por entrar bien. Vive en
 * memoria: al reiniciar la API se empieza de cero.
 */
import { isIPv6 } from "node:net";
import { HttpError } from "./http.js";
import { plural } from "./text.js";

/**
 * De quién se cuentan los intentos. En IPv6 una sola casa tiene millones de direcciones, así que
 * se cuenta su red, que son los primeros cuatro grupos. Una IPv4 escrita como IPv6 es la misma.
 */
export function networkOf(address: string): string {
  const ip = address.replace(/%.*$/, "").replace(/^::ffff:(?=\d+\.)/i, "");
  if (!isIPv6(ip)) {
    return ip;
  }
  // Los últimos dos grupos pueden venir escritos como IPv4.
  const [head = "", tail] = ip.replace(/\d+\.\d+\.\d+\.\d+$/, "0:0").split("::");
  const groups = (text: string) => text.split(":").filter(Boolean);
  const [left, right] = [groups(head), groups(tail ?? "")];
  const all = [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${all.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16)).join(":")}::/64`;
}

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

  /** Regresa un intento que se anotó antes de saber que era bueno. */
  forgive(key: string): void {
    const counter = this.counters.get(key);
    if (counter && counter.failures > 0) {
      counter.failures -= 1;
    }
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
