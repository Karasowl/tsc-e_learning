"use client";

import useSWR from "swr";
import { api, type ApiProblem } from "@/lib/api";
import type { ClientReportData, ClientReportInput } from "@/lib/contract";
import type { Loadable } from "@/lib/data";

type Answer = { scope: string; data: ClientReportData };

/**
 * Cómo quedaría el reporte. Al mover un interruptor deja a la vista lo anterior mientras llega
 * lo nuevo, para no parpadear, pero nunca los números de otro cliente ni los de antes de un error.
 */
export function usePreview(input: ClientReportInput | null): Omit<Loadable<ClientReportData>, "set"> {
  const scope = `${input?.clientId ?? ""}/${input?.serviceId ?? ""}`;
  const { data, error, isValidating, mutate } = useSWR<Answer, ApiProblem>(
    input ? ["/client-reports/preview", JSON.stringify(input)] : null,
    async () => ({ scope, data: await api.post<ClientReportData>("/client-reports/preview", input) }),
    { keepPreviousData: true, shouldRetryOnError: false, revalidateOnFocus: false }
  );
  const shown = input && !error && data?.scope === scope ? data.data : undefined;
  return {
    data: shown,
    problem: input ? error : undefined,
    loading: isValidating && shown === undefined,
    refreshing: isValidating,
    reload: () => mutate()
  };
}
