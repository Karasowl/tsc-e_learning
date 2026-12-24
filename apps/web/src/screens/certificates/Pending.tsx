"use client";

/** Por emitir: quién ya acreditó y todavía no tiene su constancia. */
import { useState } from "react";
import { CircleCheck, FilePlus2, SearchX } from "lucide-react";
import type { CertificateRow, PendingCertificate } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateShort, normalize, numberText, percentText } from "@/lib/format";
import { useQuery } from "@/lib/router";
import { BulkBar, Button, Callout, confirmAction, DataTable, Empty, Filters, Loaded, Pager, PersonLine, Refreshing, Row, Soft, Stack } from "@/ui";
import { CertificateDialog } from "./CertificateDialog";
import styles from "./certificates.module.css";
import { IssuingDialog } from "./IssuingDialog";
import { useIssue } from "./useIssue";
import { useIssueMany } from "./useIssueMany";

/** Lo más que manda la API de una vez. */
const LIST_MAX = 500;
const PAGE_SIZE = 30;
/** Hasta aquí se encuentran a simple vista, sin buscador. */
const FEW = 6;
const keyOf = ({ person, course }: Pick<PendingCertificate, "person" | "course">) => `${person.id}-${course.id}`;

export function Pending() {
  const pending = useApi<PendingCertificate[]>("/certificates/pending");
  // La ventana y el avance van aquí: al emitir la última, la lista se vacía y se los llevaría.
  const [open, setOpen] = useState<CertificateRow | null>(null);
  const many = useIssueMany();
  return (
    <>
      <Loaded
        of={pending}
        empty={(rows) =>
          rows.length === 0 && (
            <Empty icon={CircleCheck} title="Nadie está esperando su constancia" action={<Button href="/gestion/constancias">Ver las que ya salieron</Button>}>
              Salen solas al acreditar. Aquí van a quedar las que no hayan salido, como la de quien se le revocó una o la de un curso que empezó a darla después.
            </Empty>
          )
        }
      >
        {(rows) => (
          <Refreshing on={pending.refreshing}>
            <Waiting rows={rows} onSee={setOpen} onMany={(items) => void many.start(items)} />
          </Refreshing>
        )}
      </Loaded>
      {many.state ? <IssuingDialog of={many.state} onStop={many.stop} onClose={many.close} /> : null}
      {open ? <CertificateDialog key={open.id} of={open} onOpen={setOpen} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function Waiting({ rows, onSee, onMany }: { rows: PendingCertificate[]; onSee: (row: CertificateRow) => void; onMany: (rows: PendingCertificate[]) => void }) {
  const [query, setQuery] = useQuery({ search: "", page: "1" });
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const issue = useIssue({ onSee });
  const words = normalize(query.search).split(/\s+/).filter(Boolean);
  const found = rows.filter(({ person, course }) => {
    const text = normalize([person.name, person.jobTitle, course.title].join(" "));
    return words.every((word) => text.includes(word));
  });
  // A quien se le revocó una hay que leerle el motivo antes: esa se emite aparte.
  const ready = found.filter((row) => !row.revoked);
  const chosen = rows.filter((row) => picked.has(keyOf(row)));
  const page = { total: found.length, pageSize: PAGE_SIZE, page: Math.max(1, Number(query.page) || 1) };
  const askMany = async (items: PendingCertificate[], aside = 0) => {
    const one = items.length === 1;
    const sure = await confirmAction({
      title: one ? `¿Emitir la constancia de ${items[0]?.person.name}?` : `¿Emitir ${numberText(items.length)} constancias?`,
      body: [
        one ? "Sale con el nombre como está escrito aquí, y le llega el aviso." : "Salen con el nombre como está escrito aquí. A cada persona le llega el aviso de la suya.",
        aside === 0 ? "" : aside === 1 ? "La que ya tuvo una revocada se emite aparte." : `Las ${aside} que ya tuvieron una revocada se emiten aparte.`
      ].join(" "),
      confirm: one ? "Emitir constancia" : `Emitir ${numberText(items.length)}`
    });
    if (sure) {
      setPicked(new Set());
      onMany(items);
    }
  };
  return (
    <Stack gap={4}>
      {rows.length >= LIST_MAX ? (
        <Callout title={`Aquí salen las primeras ${LIST_MAX}`}>Conforme las emitas van a ir apareciendo las demás.</Callout>
      ) : null}
      {rows.length > FEW || query.search ? (
        <Filters search={{ value: query.search, onChange: (search) => setQuery({ search }), label: "Buscar persona o curso", placeholder: "Persona o curso" }} />
      ) : null}
      {found.length === 0 ? (
        <Empty icon={SearchX} title={`Nada coincide con "${query.search}"`} action={<Button onClick={() => setQuery({ search: "" })}>Borrar búsqueda</Button>}>
          Si ya tiene su constancia, búscala en Todas.
        </Empty>
      ) : (
        <>
          <Row between>
            <Soft>{found.length === 1 ? "Ya acreditó y todavía no tiene la suya." : "Ya acreditaron y todavía no tienen la suya."}</Soft>
            {ready.length > 1 ? (
              <Button variant={chosen.length > 0 ? "secondary" : "primary"} icon={FilePlus2} onClick={() => void askMany(ready, found.length - ready.length)}>
                {query.search ? `Emitir estas ${numberText(ready.length)}` : `Emitir todas (${numberText(ready.length)})`}
              </Button>
            ) : null}
          </Row>
          <DataTable
            label="Por emitir"
            rows={found.slice((page.page - 1) * PAGE_SIZE, page.page * PAGE_SIZE)}
            rowKey={keyOf}
            {...(ready.length > 0 ? { selected: picked, onSelect: setPicked } : {})}
            canSelect={(row) => !row.revoked}
            columns={[
              { key: "person", title: "Persona", main: true, cell: (row) => <PersonLine person={row.person} /> },
              {
                key: "course",
                title: "Curso",
                full: true,
                cell: ({ course, revoked }) => (
                  <span className={styles.lines}>
                    {course.title}
                    {revoked ? <small className={styles.bad}>Se le revocó la anterior{revoked.reason ? `: ${revoked.reason}` : "."}</small> : null}
                  </span>
                )
              },
              { key: "date", title: "Acreditó", cell: (row) => dateShort(row.completedAt) },
              { key: "score", title: "Calificación", cell: (row) => (row.scorePercent === null ? null : percentText(row.scorePercent)) }
            ]}
            actions={(row) => (
              <Button
                size="sm"
                busy={issue.current !== null && keyOf(issue.current) === keyOf(row)}
                disabled={issue.current !== null}
                aria-label={row.revoked ? `Emitir otra constancia a ${row.person.name}` : `Emitir la constancia de ${row.person.name}`}
                onClick={() => void issue.run(row)}
              >
                {row.revoked ? "Emitir otra" : "Emitir"}
              </Button>
            )}
          />
          <Pager of={{ ...page, items: [] }} onPage={(next) => setQuery({ page: String(next) })} noun={["pendiente", "pendientes"]} />
        </>
      )}
      <BulkBar count={chosen.length} noun={["escogida", "escogidas"]} onClear={() => setPicked(new Set())}>
        <Button size="sm" variant="primary" icon={FilePlus2} onClick={() => void askMany(chosen)}>
          {chosen.length === 1 ? "Emitirla" : "Emitirlas"}
        </Button>
      </BulkBar>
    </Stack>
  );
}
