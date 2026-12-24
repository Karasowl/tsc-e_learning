/**
 * bcrypt en un hilo aparte. Cada contraseña ocupa al procesador cerca de un tercio de segundo, y
 * en el hilo de siempre nadie más recibiría respuesta mientras tanto.
 */
import { Worker } from "node:worker_threads";

export type Job = { password: string; hash: string } | { password: string; cost: number };
export type Answer = { value: string | boolean } | { error: string };

type Waiting = { resolve: (value: string | boolean) => void; reject: (error: Error) => void };
type Thread = { worker: Worker; waiting: Waiting[] };

let thread: Thread | null = null;

function startThread(): Thread {
  // Las pruebas corren el código sin compilar.
  const file = import.meta.url.endsWith(".ts") ? "./bcrypt-thread.ts" : "./bcrypt-thread.js";
  const started: Thread = { worker: new Worker(new URL(file, import.meta.url)), waiting: [] };
  const { worker, waiting } = started;
  worker.on("message", (answer: Answer) => {
    const next = waiting.shift();
    if (waiting.length === 0) {
      // Sin nada pendiente no detiene al programa que quiere terminar.
      worker.unref();
    }
    if ("error" in answer) {
      next?.reject(new Error(answer.error));
    } else {
      next?.resolve(answer.value);
    }
  });
  const stop = (error: Error) => {
    // La siguiente contraseña enciende otro.
    thread = thread === started ? null : thread;
    waiting.splice(0).forEach(({ reject }) => reject(error));
  };
  worker.on("error", stop);
  worker.on("exit", () => stop(new Error("Se detuvo el hilo de las contraseñas.")));
  return started;
}

function send(job: Job): Promise<string | boolean> {
  thread ??= startThread();
  const { worker, waiting } = thread;
  return new Promise((resolve, reject) => {
    waiting.push({ resolve, reject });
    worker.ref();
    worker.postMessage(job);
  });
}

export const hashPassword = (password: string, cost: number) => send({ password, cost }) as Promise<string>;
export const matchesHash = (password: string, hash: string) => send({ password, hash }) as Promise<boolean>;
