"use client";

/**
 * Manda de uno en uno, nunca dos a la vez. Si algo no llega insiste, cada vez con más calma, y
 * de inmediato al volver la señal.
 */
import type { ApiProblem } from "@/lib/api";
import { whenBackOnline } from "@/lib/connection";
import { asProblem } from "@/lib/data";

export type Step = (signal: AbortSignal) => Promise<void>;

const LONGEST_WAIT_MS = 15_000;

export function sendQueue({
  next,
  onSent,
  onFailed
}: {
  /** Qué sigue por mandar, o null. `pausing`: la persona está escribiendo. */
  next: (pausing: boolean) => Step | null;
  onSent: () => void;
  /** Regresa si vale la pena insistir. */
  onFailed: (problem: ApiProblem) => boolean;
}) {
  let working = false;
  let pausing = false;
  let failures = 0;
  let soon: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let underway: AbortController | undefined;

  const work = async () => {
    if (working) {
      return;
    }
    working = true;
    clearTimeout(retry);
    try {
      for (let step = next(pausing); step; step = next(pausing)) {
        underway = new AbortController();
        const { signal } = underway;
        try {
          await step(signal);
        } catch (error) {
          if (signal.aborted) {
            continue;
          }
          throw error;
        }
        failures = 0;
        onSent();
      }
    } catch (error) {
      if (onFailed(asProblem(error))) {
        retry = setTimeout(work, Math.min(LONGEST_WAIT_MS, 1000 * 2 ** failures));
        failures += 1;
      }
    } finally {
      working = false;
    }
  };

  /** Con `pause` espera a que deje de haber cambios por ese tiempo. */
  const send = (pause = 0) => {
    clearTimeout(soon);
    pausing = pause > 0;
    if (pausing) {
      soon = setTimeout(send, pause);
    } else {
      void work();
    }
  };

  const stopOnline = whenBackOnline(() => send());
  return {
    send,
    /** Lo que sigue urge: no espera a que termine lo que iba en camino. */
    hurry() {
      underway?.abort();
      failures = 0;
      send();
    },
    stop() {
      clearTimeout(soon);
      clearTimeout(retry);
      stopOnline();
    }
  };
}
