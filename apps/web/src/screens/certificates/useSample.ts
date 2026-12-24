"use client";

/** La muestra de un diseño: el PDF de verdad, con una persona inventada y los firmantes de hoy. */
import { useEffect, useState } from "react";
import useSWR from "swr";
import { download, type ApiProblem } from "@/lib/api";
import type { TemplateBody } from "@/lib/contract";
import { refresh } from "@/lib/data";
import { useDebounced } from "@/lib/hooks";

/** Empieza con "/" para que se vuelva a pedir sola cuando regresa la señal, como todo lo demás. */
const KEY = "/muestra-de-constancia";
export const refreshSample = () => refresh(KEY);

export type Sample = { url: string | undefined; problem: ApiProblem | undefined; working: boolean };

export function useSample(body: TemplateBody | null): Sample {
  const asked = body ? JSON.stringify(body) : "";
  // Se dibuja al dejar de escribir: cada muestra es una hoja completa.
  const wanted = useDebounced(asked, 700);
  const { data, error, isValidating } = useSWR<Blob, ApiProblem>(
    wanted ? `${KEY} ${wanted}` : null,
    async () => (await download("/certificate-templates/preview", { method: "POST", body: JSON.parse(wanted) })).blob,
    { keepPreviousData: true, shouldRetryOnError: false, revalidateOnFocus: false }
  );
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!data) {
      return;
    }
    const made = URL.createObjectURL(data);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [data]);
  return { url, problem: body ? error : undefined, working: isValidating || asked !== wanted };
}
