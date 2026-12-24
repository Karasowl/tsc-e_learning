/**
 * La hora de TSC, sin fiarse de la del teléfono, que puede estar mal o cambiarse a mano. Avanza
 * con el cronómetro del navegador. Con la pantalla apagada muchos teléfonos lo detienen: lo
 * dormido se suma con la hora del teléfono, y queda en duda hasta que TSC la confirme.
 */
import { isOnline } from "@/lib/connection";
import type { ExamAttempt, IsoDate } from "@/lib/contract";
import { plural } from "@/lib/format";
import { toast } from "@/ui/toast";

/** `drift`: cuánto le llevaba la hora de TSC a la del teléfono la última vez que contestó. */
export function tscClock(drift: number) {
  let wall = Date.now();
  let steady = performance.now();
  let ahead = wall + drift - steady;
  let sure = false;
  const now = () => {
    const slept = Date.now() - wall - (performance.now() - steady);
    wall = Date.now();
    steady = performance.now();
    if (slept > 1000) {
      ahead += slept;
      sure = false;
    }
    return steady + ahead;
  };
  return {
    now,
    drift: () => now() - Date.now(),
    /** TSC la confirmó y el teléfono no ha dormido desde entonces. */
    isSure: () => sure,
    /** Lo que contestó TSC, y cuántos milisegundos tardó en contestar. */
    set(serverNow: IsoDate, tookMs: number) {
      now();
      ahead = Date.parse(serverNow) + tookMs / 2 - steady;
      sure = true;
    }
  };
}

/** "Te quedan 5 minutos." */
export function timeLeftText(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  const [count, time] = seconds > 50 ? [minutes, plural(minutes, "minuto", "minutos")] : [seconds, plural(seconds, "segundo", "segundos")];
  return `${count === 1 ? "Te queda" : "Te quedan"} ${time}.`;
}

/** Avisa con calma a los 5 minutos y al último. Quien no ve el reloj solo se entera al último. */
export function timeWarner({ hideTimer, startedAt, dueAt }: ExamAttempt) {
  const lasts = dueAt ? (Date.parse(dueAt) - Date.parse(startedAt)) / 1000 : 0;
  // En un examen que dura casi lo mismo que el aviso, el aviso estorba.
  const marks = (hideTimer ? [60] : [60, 300]).filter((at) => lasts > at * 1.2);
  let warnedAt = Infinity;
  return (seconds: number) => {
    const mark = marks.find((at) => seconds <= at);
    if (mark && mark < warnedAt) {
      warnedAt = mark;
      const then = isOnline() ? "Al llegar a cero, tu examen se entrega solo." : "Busca señal para que tu examen llegue a tiempo.";
      toast.info(`${timeLeftText(seconds)} ${then}`);
    }
  };
}
