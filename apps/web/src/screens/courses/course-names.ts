"use client";

/**
 * Los nombres que ya se teclearon y todavía no se guardan, por lugar: cada sección, las secciones y
 * los exámenes. Viven con el curso y no con su campo: al cambiar de pestaña se siguen guardando.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiProblem } from "@/lib/api";
import { whenBackOnline } from "@/lib/connection";
import { asProblem } from "@/lib/data";
import { useLeaveGuard } from "@/lib/router";
import { confirmLeave } from "@/ui";

type Line = { titles: string[]; problem: ApiProblem | null; send: (title: string) => Promise<unknown> };

/** `dirty`: hay algo más sin guardar, y por eso ya se pregunta al salir. */
export function useNames(dirty: boolean) {
  const [lines, setLines] = useState<ReadonlyMap<string, Line>>(new Map());
  const latest = useRef(lines);
  const running = useRef(new Map<string, Promise<boolean>>());

  const put = useCallback((place: string, line: Line | null) => {
    const next = new Map(latest.current);
    if (line && line.titles.length > 0) {
      next.set(place, line);
    } else {
      next.delete(place);
    }
    latest.current = next;
    setLines(next);
  }, []);

  /** Van en orden, y si uno falla los demás esperan. Falso si no se pudo con todos. */
  const run = useCallback(
    (place: string) => {
      const work = async () => {
        for (let line = latest.current.get(place); line; line = latest.current.get(place)) {
          const { titles, send } = line;
          put(place, { ...line, problem: null });
          const problem = await send(titles[0] ?? "").then(() => null, asProblem);
          // Mientras tanto se pudieron teclear más, o quitarse la sección.
          const now = latest.current.get(place);
          put(place, now ? { ...now, titles: problem ? now.titles : now.titles.slice(1), problem } : null);
          if (problem) {
            return !now;
          }
        }
        return true;
      };
      const turn = running.current.get(place) ?? work().finally(() => running.current.delete(place));
      running.current.set(place, turn);
      return turn;
    },
    [put]
  );

  const flush = useCallback(async () => (await Promise.all([...latest.current.keys()].map(run))).every(Boolean), [run]);
  useEffect(() => whenBackOnline(() => void flush()), [flush]);
  useLeaveGuard(lines.size > 0, async () => (await flush()) || dirty || confirmLeave());

  return {
    waiting: lines.size > 0,
    problem: [...lines.values()].find((line) => line.problem)?.problem ?? null,
    flush,
    drop: (place: string) => put(place, null),
    /** Lo que espera en ese lugar. */
    at: (place: string) => {
      const line = lines.get(place);
      return {
        titles: line?.titles ?? [],
        failed: Boolean(line?.problem),
        add: (title: string, send: Line["send"]) => {
          const now = latest.current.get(place);
          put(place, { titles: [...(now?.titles ?? []), title], problem: now?.problem ?? null, send });
          void run(place);
        },
        drop: () => put(place, null)
      };
    }
  };
}

export type Names = ReturnType<typeof useNames>;
