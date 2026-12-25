"use client";

/** Marcar en qué va el papel, de una constancia o de varias, y regresarlo si fue sin querer. */
import { api } from "@/lib/api";
import type { CertificateRow, CertificateStep } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { numberText } from "@/lib/format";
import { toast } from "@/ui";
import { markedAt, refreshCertificates, STEP, stepsUpTo } from "./words";

/** Las que caben en una sola petición. */
const AT_ONCE = 200;

async function send(rows: CertificateRow[], step: CertificateStep, more: { note?: string; undo?: true } = {}) {
  for (let from = 0; from < rows.length; from += AT_ONCE) {
    const ids = rows.slice(from, from + AT_ONCE).map((row) => row.id);
    await api.post<{ updated: number }>("/certificates/track", { ids, step, ...more });
  }
}

/** Quita solo lo que se puso: a cada una, desde el primer paso que le faltaba. */
async function takeBack(rows: CertificateRow[], step: CertificateStep) {
  for (const first of stepsUpTo(step)) {
    await send(rows.filter((row) => stepsUpTo(step).find((item) => !markedAt(row, item)) === first), first, { undo: true });
  }
}

/** "Quedó marcada como impresa." o "Quedaron 12 marcadas como impresas. Otras 3 ya lo estaban." */
function doneText(changed: number, already: number, step: CertificateStep): string {
  const { one, many } = STEP[step];
  const rest = already === 0 ? "" : already === 1 ? " Otra ya lo estaba." : ` Otras ${numberText(already)} ya lo estaban.`;
  return `${changed === 1 ? `Quedó marcada como ${one}.` : `Quedaron ${numberText(changed)} marcadas como ${many}.`}${rest}`;
}

let undoable: Array<{ ids: Set<string>; forget: () => void }> = [];
/** Lo que se vuelve a marcar ya no se deshace desde el aviso de antes: quitaría también lo nuevo. */
function forgetOlder(rows: CertificateRow[]) {
  undoable = undoable.filter(({ ids, forget }) => {
    const again = rows.some((row) => ids.has(row.id));
    if (again) {
      forget();
    }
    return !again;
  });
}

/** `quiet`: en el detalle el paso cambia a la vista, y un aviso encima lo taparía. */
export function useTrack({ quiet = false }: { quiet?: boolean } = {}) {
  const undo = useAction(takeBack, { ok: "Quedaron como estaban.", onDone: refreshCertificates });
  const mark = useAction(async (rows: CertificateRow[], step: CertificateStep, note?: string) => {
    const missing = rows.filter((row) => !markedAt(row, step));
    forgetOlder(missing);
    await send(missing, step, note ? { note } : {});
    refreshCertificates();
    if (quiet) {
      return true;
    }
    if (missing.length === 0) {
      toast.info(rows.length === 1 ? `Ya estaba marcada como ${STEP[step].one}.` : `Todas estaban ya marcadas como ${STEP[step].many}.`);
    } else {
      const forget = toast.ok(doneText(missing.length, rows.length - missing.length, step), { label: "Deshacer", run: () => void undo.run(missing, step) });
      undoable = [...undoable, { ids: new Set(missing.map((row) => row.id)), forget }].slice(-3);
    }
    return true;
  });
  const unmark = useAction(
    async (rows: CertificateRow[], step: CertificateStep) => {
      const marked = rows.filter((row) => markedAt(row, step));
      forgetOlder(marked);
      await send(marked, step, { undo: true });
      return marked.length;
    },
    {
      ok: (count) => (quiet ? null : count === 1 ? "Se quitó la marca." : `Se quitó la marca a ${numberText(count)} constancias.`),
      onDone: refreshCertificates
    }
  );
  return { mark: mark.run, unmark: unmark.run, busy: mark.busy || unmark.busy };
}
