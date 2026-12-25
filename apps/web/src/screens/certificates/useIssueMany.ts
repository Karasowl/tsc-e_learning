"use client";

/** Emitir muchas constancias, una tras otra, con su avance. Se puede detener, y lo que falle no detiene a las demás. */
import { useEffect, useRef, useState } from "react";
import type { ApiProblem } from "@/lib/api";
import type { CertificateRow, PendingCertificate } from "@/lib/contract";
import { asProblem } from "@/lib/data";
import { issueCertificate } from "./useIssue";
import { refreshCertificates } from "./words";

export type Issuing = {
  working: boolean;
  total: number;
  issued: CertificateRow[];
  failed: Array<{ item: PendingCertificate; message: string }>;
  /** Por qué se quedó a la mitad: se fue la señal o la persona la detuvo. */
  halted: ApiProblem | "STOPPED" | null;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** La API atiende 300 peticiones por minuto de cada persona. A este paso nunca se llega. */
const PACE = 240;
const TOO_MANY = 429;

export function useIssueMany() {
  const [state, setState] = useState<Issuing | null>(null);
  const stopped = useRef(false);
  useEffect(() => {
    stopped.current = false;
    // Quien se va de la pantalla ya no ve el avance: no se sigue a escondidas.
    return () => void (stopped.current = true);
  }, []);

  const start = async (items: PendingCertificate[]) => {
    stopped.current = false;
    let now: Issuing = { working: true, total: items.length, issued: [], failed: [], halted: null };
    const show = (patch: Partial<Issuing>) => setState((now = { ...now, ...patch }));
    show({});
    for (const item of items) {
      const [result] = await Promise.all([issueOne(item, stopped), wait(PACE)]);
      if (result === "STOPPED" || stopped.current) {
        show({ halted: "STOPPED", ...(isRow(result) ? { issued: [...now.issued, result] } : {}) });
        break;
      }
      if (isRow(result)) {
        show({ issued: [...now.issued, result] });
      } else if (result.offline) {
        show({ halted: result });
        break;
      } else if (result.code === "ALREADY_ISSUED") {
        // Alguien más se adelantó: esa persona ya tiene la suya.
        show({ total: now.total - 1 });
      } else {
        show({ failed: [...now.failed, { item, message: result.message }] });
      }
    }
    show({ working: false });
    refreshCertificates();
  };
  return { state, start, stop: () => void (stopped.current = true), close: () => setState(null) };
}

const isRow = (result: CertificateRow | ApiProblem | "STOPPED"): result is CertificateRow => typeof result === "object" && "folio" in result;

/** Emite una. Si van demasiadas seguidas espera y lo vuelve a intentar. */
async function issueOne(item: PendingCertificate, stopped: { current: boolean }): Promise<CertificateRow | ApiProblem | "STOPPED"> {
  while (!stopped.current) {
    try {
      return await issueCertificate(item);
    } catch (error) {
      const problem = asProblem(error);
      if (problem.status !== TOO_MANY) {
        return problem;
      }
      await wait(5000);
    }
  }
  return "STOPPED";
}
