/** El hilo donde se cifran y se comparan las contraseñas, una por una y en orden. Lo enciende bcrypt.ts. */
import bcrypt from "bcryptjs";
import { parentPort } from "node:worker_threads";
import type { Answer, Job } from "./bcrypt.js";

function work(job: Job): Answer {
  try {
    return { value: "cost" in job ? bcrypt.hashSync(job.password, job.cost) : bcrypt.compareSync(job.password, job.hash) };
  } catch (error) {
    return { error: String(error) };
  }
}

parentPort?.on("message", (job: Job) => parentPort?.postMessage(work(job)));
