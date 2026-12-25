"use client";

import useSWR from "swr";
import { api, type ApiProblem } from "@/lib/api";
import type { ClientReportData, ClientReportInput } from "@/lib/contract";
import type { Loadable } from "@/lib/data";

export type Preview = Omit<Loadable<ClientReportData>, "set">;
/** No es que haya fallado: hay algo que corregir en lo que se escogió. */
export const needsFix = (problem: ApiProblem | undefined) => problem !== undefined && Object.keys(problem.fields).length > 0;
type Answer = { scope: string; data: ClientReportData };

/**
 * Cómo quedaría el reporte. Al mover un interruptor deja a la vista lo anterior mientras llega
 * lo nuevo, para no parpadear, pero nunca los números de otro cliente ni los de antes de un error.
 */
export function usePreview(input: ClientReportInput | null): Preview {
  const scope = `${input?.clientId ?? ""}/${input?.serviceId ?? ""}`;
  const { data, error, isValidating, mutate } = useSWR<Answer, ApiProblem>(
    // Empieza con "/" para que se vuelva a pedir sola cuando regresa la señal, como todo lo demás.
    input ? `/vista-previa ${JSON.stringify(input)}` : null,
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
