import assert from "node:assert/strict";
import { test } from "node:test";
import { startJobs } from "./jobs.js";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("una tarea que falla no detiene a las demás ni a sí misma, y al parar espera a la que va corriendo", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = { good: 0, bad: 0, errors: 0 };
  let release: () => void = () => {};
  const jobs = startJobs(
    { info: () => {}, error: () => (calls.errors += 1) } as never,
    [
      {
        name: "good",
        everyMs: 1_000,
        run: async () => {
          calls.good += 1;
          if (calls.good === 2) {
            await new Promise<void>((resolve) => (release = resolve));
          }
          return 1;
        }
      },
      {
        name: "bad",
        everyMs: 1_000,
        run: async () => {
          calls.bad += 1;
          throw new Error("sin conexión");
        }
      }
    ]
  );
  const advance = async (ms: number) => {
    context.mock.timers.tick(ms);
    for (let index = 0; index < 10; index += 1) {
      await Promise.resolve();
    }
  };

  await advance(2_000);
  await advance(500);
  assert.deepEqual(calls, { good: 1, bad: 1, errors: 1 });
  await advance(1_000);
  assert.equal(calls.good, 2);

  // Sigue ocupada: no empieza otra vuelta encima.
  await advance(5_000);
  assert.equal(calls.good, 2);
  assert.ok(calls.bad >= 2);

  let stopped = false;
  const stopping = jobs.stop().then(() => (stopped = true));
  await advance(0);
  assert.equal(stopped, false);
  release();
  context.mock.timers.reset();
  await wait(5);
  await stopping;
  assert.equal(stopped, true);
});
