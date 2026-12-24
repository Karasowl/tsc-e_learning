"use client";

/**
 * Alta de varias personas: se pega la lista, se revisa y se corrige sin guardar nada, y al
 * confirmar quedan de alta, cada quien con su enlace.
 */
import { useState } from "react";
import { api } from "@/lib/api";
import type { ImportInput, ImportResult, JobProfile, ServiceRow } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { phoneText } from "@/lib/format";
import { useLeaveGuard } from "@/lib/router";
import { confirmAction, Page, PageHeader, type Question } from "@/ui";
import type { PersonLink } from "./AccessLinks";
import { ImportColumns } from "./ImportColumns";
import { ImportDone } from "./ImportDone";
import { ImportReview } from "./ImportReview";
import { ImportStart } from "./ImportStart";
import { knownNames, linesOf, withResult, type Draft, type Reviewed, type Work } from "./import-draft";
import { readTable, understand } from "./import-reader";

/** Lo que ya se guardó. Al corregir los que faltaron, se suma. */
export type Saved = { links: PersonLink[]; updated: number; rest: Work | null };

const send = ({ rows, dryRun, createServices }: Omit<ImportInput, "rows"> & { rows: Array<Pick<Reviewed, "cells">> }) =>
  api.post<ImportResult>("/people/import", { rows: rows.map((row) => row.cells), dryRun, createServices } satisfies ImportInput);

export default function Import() {
  const services = useApi<ServiceRow[]>("/services", { status: "ACTIVE" });
  const profiles = useApi<JobProfile[]>("/job-profiles");
  const [text, setText] = useState("");
  /** Se está diciendo qué trae cada columna. */
  const [choosing, setChoosing] = useState<Draft | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [downloaded, setDownloaded] = useState(false);

  const review = useAction(
    async (draft: Draft): Promise<Work> => {
      const lines = linesOf(draft);
      return { draft, rows: lines.length > 0 ? withResult(lines, await send({ ...draft, rows: lines, dryRun: true })) : [] };
    },
    {
      inline: true,
      onDone: (next) => {
        const some = next.rows.length > 0;
        setWork(some ? next : null);
        setSaved((before) => (before && !some ? { ...before, rest: null } : before));
        setChoosing(null);
      }
    }
  );
  const save = useAction(
    async ({ draft, rows }: Work) => {
      const result = await send({ ...draft, rows, dryRun: false });
      return { draft, rows: withResult(rows, result), updated: result.updated };
    },
    {
      inline: true,
      onDone: ({ draft, rows, updated }) => {
        refresh("/people", "/services", "/assignments", "/dashboard", "/job-profiles");
        const failed = rows.filter((row) => row.result === "FAILED");
        const entered = rows.filter((row) => row.result !== "FAILED").map((row) => row.at);
        setSaved({
          links: [...(saved?.links ?? []), ...rows.flatMap(linkOf)],
          updated: (saved?.updated ?? 0) + updated,
          rest: failed.length > 0 ? { rows: failed, draft: { ...draft, removed: new Set([...draft.removed, ...entered]) } } : null
        });
        setDownloaded(false);
        setWork(null);
      }
    }
  );

  const read = (source: string) => {
    const table = readTable(source);
    const known = knownNames(services.data ?? [], (profiles.data ?? []).map((profile) => profile.name));
    const columns = understand(table, known);
    const draft: Draft = { table, columns, known, edits: new Map(), removed: new Set(), createServices: false };
    if (columns.includes("name")) {
      void review.run(draft);
    } else {
      setChoosing(draft);
    }
  };

  const pending = saved && !downloaded ? saved.links.length - sent.size : 0;
  useLeaveGuard(work !== null || pending > 0, () =>
    confirmAction(save.busy ? LEAVE_SAVING : work ? leaveList(saved !== null) : leaveLinks(pending))
  );

  return (
    <Page width={work ? "wide" : "normal"}>
      <PageHeader
        title="Alta de varias personas"
        back={{ href: "/gestion/personas", label: "Colaboradores" }}
        lead={
          work
            ? saved
              ? "Corrige los que faltaron. Los demás ya quedaron guardados."
              : "Revisa la lista. Todavía no se guarda nada."
            : saved
              ? null
              : "Nada se guarda hasta que revises la lista y la confirmes."
        }
      />
      {work ? (
        <ImportReview
          work={work}
          services={services.data ?? []}
          review={review}
          save={save}
          onColumns={() => setChoosing(work.draft)}
          leave={{ label: saved ? "Volver a los enlaces" : "Empezar de nuevo", run: () => setWork(null) }}
        />
      ) : saved ? (
        <ImportDone
          saved={saved}
          sent={sent}
          onSent={setSent}
          onDownload={() => setDownloaded(true)}
          fixing={review.busy}
          onFix={(rest) => void review.run(rest)}
          onRestart={() => {
            setSaved(null);
            setSent(new Set());
            setText("");
          }}
        />
      ) : (
        <ImportStart text={text} onText={setText} onRead={read} busy={review.busy} problem={choosing ? null : review.problem} />
      )}
      {choosing ? (
        <ImportColumns
          draft={choosing}
          busy={review.busy}
          problem={review.problem}
          onClose={() => setChoosing(null)}
          onSave={(columns) => void review.run({ ...choosing, columns })}
        />
      ) : null}
    </Page>
  );
}

const linkOf = ({ personId, name, access, cells: { phone, employeeCode, email } }: Reviewed): PersonLink[] =>
  personId && access ? [{ id: personId, name, detail: phoneText(phone) || employeeCode || email || null, access }] : [];

const LEAVE_SAVING: Question = {
  title: "¿Salir mientras se guarda?",
  body: "La lista se está guardando. Si te quedas un momento, aquí mismo salen los enlaces para mandarlos.",
  confirm: "Salir",
  cancel: "Seguir aquí"
};

const leaveList = (partly: boolean): Question => ({
  title: "¿Salir sin guardar?",
  body: partly
    ? "Los renglones que estás corrigiendo no se han guardado."
    : "Todavía no se guarda a nadie de esta lista. Si sales, la tienes que volver a pegar.",
  confirm: "Salir sin guardar",
  cancel: "Seguir aquí",
  danger: true
});

const leaveLinks = (pending: number): Question => ({
  title: "¿Salir sin mandar los enlaces?",
  body: `${pending === 1 ? "Falta 1" : `Faltan ${pending}`} por mandar. Después puedes sacar enlaces nuevos en Colaboradores, con el filtro de quienes no han activado su cuenta.`,
  confirm: "Salir",
  cancel: "Seguir aquí"
});
