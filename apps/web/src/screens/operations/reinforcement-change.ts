"use client";

/** Cambiar un refuerzo cuando varias personas pueden atenderlo a la vez. */
import { api, ApiProblem } from "@/lib/api";
import type { ReinforcementDetail } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { toast } from "@/ui";

export type Changes = {
  /** Con lo que quedó. */
  onDone: (next: ReinforcementDetail) => void;
  /** Alguien más lo resolvió antes: hay que volver a leerlo para enseñar quién y cuándo. */
  onGone: () => void;
};

export const refreshReinforcements = () => refresh("/reinforcements?", "/assignments", "/people", "/services", "/dashboard");

export function useReinforcementChange<A extends unknown[]>(
  work: (...args: A) => Promise<ReinforcementDetail>,
  { ok, inline, onDone, onGone }: Changes & { ok: (next: ReinforcementDetail) => string; inline?: boolean }
) {
  return useAction(
    async (...args: A) => {
      try {
        return await work(...args);
      } catch (error) {
        if (error instanceof ApiProblem && error.code === "ALREADY_RESOLVED") {
          toast.info(error.message);
          onGone();
          refreshReinforcements();
          return null;
        }
        throw error;
      }
    },
    {
      inline: inline ?? false,
      ok: (next) => (next ? ok(next) : null),
      onDone: (next) => {
        if (next) {
          onDone(next);
          refreshReinforcements();
        }
      }
    }
  );
}

export const reinforcementPath = (id: string) => `/reinforcements/${id}`;
export const change = (id: string, input: { assigneeId?: string | null; scheduledFor?: string | null }) =>
  api.put<ReinforcementDetail>(reinforcementPath(id), input);
