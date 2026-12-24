"use client";

/**
 * Imprimir constancias: un solo PDF con una por hoja, para firmarse a mano. Bajarlo no las
 * marca como impresas, porque la impresora puede fallar: se pregunta después.
 */
import { useState } from "react";
import { ApiProblem, download, saveFile, type Download } from "@/lib/api";
import type { CertificateRow } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { confirmAction, toast } from "@/ui";
import { PrintedDialog } from "./PrintedDialog";
import { refreshCertificates } from "./words";

const PRINT_MAX = 100;

export function usePrint({ onMarked, onDropped }: { onMarked?: () => void; onDropped?: (left: CertificateRow[]) => void } = {}) {
  const [printed, setPrinted] = useState<{ rows: CertificateRow[]; file: Download } | null>(null);
  const get = useAction(async (rows: CertificateRow[]) => {
    // Otra persona pudo revocar alguna mientras se escogían: se quita y se vuelve a pedir.
    for (let left: CertificateRow[] | null = rows; left; ) {
      try {
        const file = await download("/certificates/print", { method: "POST", body: { ids: left.map((row) => row.id) } });
        saveFile(file);
        setPrinted({ rows: left, file });
        return;
      } catch (error) {
        left = await withoutRevoked(error, left);
        if (left) {
          onDropped?.(left);
        }
      }
    }
  });
  return {
    run: async (rows: CertificateRow[]) => {
      if (rows.length > PRINT_MAX) {
        toast.info(`Se imprimen hasta ${PRINT_MAX} a la vez. Quita ${rows.length - PRINT_MAX} de la selección.`);
      } else {
        await get.run(rows);
      }
    },
    busy: get.busy,
    dialog: printed ? (
      <PrintedDialog
        {...printed}
        onClose={() => setPrinted(null)}
        onMarked={() => {
          setPrinted(null);
          onMarked?.();
        }}
      />
    ) : null
  };
}

/** Las que quedan sin las revocadas, que la API nombra por su folio. Null si la persona prefiere no seguir. */
async function withoutRevoked(error: unknown, rows: CertificateRow[]): Promise<CertificateRow[] | null> {
  if (!(error instanceof ApiProblem) || error.code !== "REVOKED") {
    throw error;
  }
  refreshCertificates();
  const left = rows.filter((row) => !error.message.includes(row.folio));
  const out = rows.length - left.length;
  if (out === 0 || left.length === 0) {
    throw error;
  }
  const sure = await confirmAction({
    title: out === 1 ? "Una de las que escogiste está revocada" : `${out} de las que escogiste están revocadas`,
    body: error.message,
    confirm: `${out === 1 ? "Quitarla" : "Quitarlas"} e imprimir ${left.length === 1 ? "la otra" : `las otras ${left.length}`}`
  });
  return sure ? left : null;
}
