/**
 * Lo que la plataforma hace sola, sin que nadie se lo pida. Cada tarea va por su lado: si
 * el correo se atora, los exámenes se siguen cerrando a tiempo.
 */
import type { FastifyBaseLogger } from "fastify";
import { getConfig } from "./config.js";
import { deliverEmails } from "./email-queue.js";
import { closeExpiredAttempts } from "./exam-closing.js";
import { deliverPushes } from "./push.js";
import { sendReminders } from "./reminders.js";
import { cleanStaleUploads } from "./uploads.js";

export type Job = { name: string; everyMs: number; run: (now: Date) => Promise<number> };

const MINUTE = 60_000;

function platformJobs(): Job[] {
  const { enabled, intervalMs } = getConfig().notificationsWorker;
  return [
    { name: "exams", everyMs: MINUTE / 2, run: closeExpiredAttempts },
    { name: "push", everyMs: MINUTE / 4, run: deliverPushes },
    ...(enabled ? [{ name: "emails", everyMs: intervalMs, run: deliverEmails }] : []),
    { name: "reminders", everyMs: 15 * MINUTE, run: sendReminders },
    { name: "uploads", everyMs: 360 * MINUTE, run: cleanStaleUploads }
  ];
}

/** Repite cada tarea con su propio ritmo. La siguiente vuelta empieza cuando terminó la anterior. */
export function startJobs(log: Pick<FastifyBaseLogger, "info" | "error">, jobs = platformJobs()): { stop(): Promise<void> } {
  let stopped = false;
  const timers = new Map<string, NodeJS.Timeout>();
  const running = new Set<Promise<void>>();

  const schedule = (job: Job, delay: number) => {
    if (!stopped) {
      timers.set(job.name, setTimeout(() => void track(job), delay).unref());
    }
  };

  const track = async (job: Job) => {
    const work = (async () => {
      try {
        const done = await job.run(new Date());
        if (done > 0) {
          log.info({ job: job.name, done }, "Tarea automática terminada");
        }
      } catch (error) {
        log.error({ job: job.name, err: error }, "Falló una tarea automática");
      }
    })();
    running.add(work);
    await work;
    running.delete(work);
    schedule(job, job.everyMs);
  };

  jobs.forEach((job, index) => schedule(job, 2_000 + index * 500));

  return {
    async stop() {
      stopped = true;
      timers.forEach((timer) => clearTimeout(timer));
      await Promise.all(running);
    }
  };
}
