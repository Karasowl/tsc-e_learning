"use client";

/** Qué va a pasar con cada persona de la lista, y corregir lo que haga falta antes de guardar. */
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Columns3, PencilLine, Trash2, TriangleAlert, UserPlus, type LucideIcon } from "lucide-react";
import type { ImportResult, ServiceRow } from "@/lib/contract";
import type { Action } from "@/lib/data";
import { listText, phoneText } from "@/lib/format";
import {
  Button,
  Card,
  type Column,
  confirmAction,
  DataTable,
  IconButton,
  Pager,
  Pill,
  Refreshing,
  Row,
  Section,
  Soft,
  Stack,
  Strong,
  Tabs,
  toast
} from "@/ui";
import { ImportRowForm } from "./ImportRowForm";
import { askToSave, ImportSaveBar } from "./ImportSaveBar";
import { ImportServices } from "./ImportServices";
import { shortLabel, unknownServices, type Draft, type Reviewed, type Work } from "./import-draft";
import { COLUMN_KINDS, valuesOf } from "./import-reader";
import styles from "./import.module.css";

const PAGE_SIZE = 50;
const VIEWS = ["failed", "warned", "all"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABEL: Record<View, string> = { failed: "Por corregir", warned: "Con aviso", all: "Toda la lista" };

export function ImportReview({
  work,
  services,
  review,
  save,
  onColumns,
  leave
}: {
  work: Work;
  services: ServiceRow[];
  review: Action<[Draft], Work>;
  save: Action<[Work], unknown>;
  onColumns: () => void;
  leave: { label: string; run: () => void };
}) {
  const { draft, rows } = work;
  const [view, setView] = useState<View | null>(null);
  const [page, setPage] = useState(1);
  /** El renglón abierto, por su lugar en la lista original. */
  const [editing, setEditing] = useState<number | null>(null);
  const unknown = useMemo(() => (services.length > 0 ? unknownServices(rows, services) : []), [rows, services]);

  const groups: Record<View, Reviewed[]> = {
    failed: rows.filter((row) => row.result === "FAILED"),
    warned: rows.filter((row) => row.warning),
    all: rows
  };
  const views = VIEWS.filter((key) => key === "all" || groups[key].length > 0);
  // Empieza por lo que hay que corregir. Al acabarse un grupo, pasa al que sigue.
  const shown = view && views.includes(view) ? view : (views[0] ?? "all");
  const list = groups[shown];

  const latest = useRef<Draft | null>(draft);
  useEffect(() => {
    latest.current = draft;
    return () => {
      latest.current = null;
    };
  }, [draft]);
  const remove = async ({ at, name }: Reviewed) => {
    if (await review.run({ ...draft, removed: new Set([...draft.removed, at]) })) {
      toast.ok(name ? `${name} ya no está en la lista.` : "Renglón quitado.", {
        label: "Deshacer",
        run: () => {
          // Lo que se haya corregido desde entonces se queda.
          const now = latest.current;
          if (now) {
            void review.run({ ...now, removed: new Set([...now.removed].filter((other) => other !== at)) });
          }
        }
      });
    }
  };
  const open = rows.find((row) => row.at === editing);

  return (
    <Stack gap={5}>
      <Understood of={draft} onColumns={onColumns} leave={leave} edited={draft.edits.size + draft.removed.size > 0} />
      {unknown.length > 0 ? <ImportServices unknown={unknown} services={services} draft={draft} busy={review.busy} onChange={(next) => void review.run(next)} /> : null}
      <Refreshing on={review.busy}>
        <Stack gap={4}>
          {views.length > 1 ? (
            <Tabs
              label="Qué renglones ver"
              value={shown}
              onChange={(next) => {
                setView(next);
                setPage(1);
              }}
              items={views.map((key) => ({ key, label: VIEW_LABEL[key], count: groups[key].length }))}
            />
          ) : null}
          <DataTable
            label="Personas de la lista"
            rows={list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
            rowKey={(row) => String(row.at)}
            onOpen={(row) => setEditing(row.at)}
            columns={COLUMNS}
            actions={(row) => (
              <Row gap={2} tight>
                <Button size="sm" icon={PencilLine} onClick={() => setEditing(row.at)}>
                  {row.result === "FAILED" ? "Corregir" : "Editar"}
                </Button>
                <IconButton icon={Trash2} label={`Quitar a ${row.name || `renglón ${row.row}`} de la lista`} onClick={() => void remove(row)} />
              </Row>
            )}
          />
          <Pager of={{ items: list, total: list.length, page, pageSize: PAGE_SIZE }} onPage={setPage} noun={["persona", "personas"]} />
        </Stack>
      </Refreshing>
      <ImportSaveBar
        rows={rows}
        busy={save.busy}
        checking={review.busy}
        problem={editing === null ? (review.problem ?? save.problem) : null}
        lost={save.problem !== null && !(save.problem.status >= 400 && save.problem.status < 500)}
        onCheck={() => void review.run(draft).then((next) => next && save.clear())}
        onSave={async () => {
          const newServices = draft.createServices ? unknown.filter((service) => !service.repeated).map((service) => service.name) : [];
          if (await askToSave(rows, newServices)) {
            void save.run(work);
          }
        }}
      />
      {open ? (
        <ImportRowForm
          key={open.at}
          row={open}
          left={groups.failed.length}
          services={services}
          review={review}
          draft={draft}
          onClose={() => setEditing(null)}
          onNext={(next) => setEditing(open.result === "FAILED" ? nextToFix(next.rows, open.at) : null)}
          onRemove={() => {
            setEditing(null);
            void remove(open);
          }}
        />
      ) : null}
    </Stack>
  );
}

/** El siguiente por corregir después de ese. Al llegar al último, vuelve al primero. */
function nextToFix(rows: Reviewed[], at: number): number | null {
  const failed = rows.filter((row) => row.result === "FAILED");
  return (failed.find((row) => row.at > at) ?? failed[0])?.at ?? null;
}

const OUTCOME: Record<ImportResult["rows"][number]["result"], { label: string; tone: "ok" | "info" | "neutral" | "bad"; icon: LucideIcon }> = {
  CREATED: { label: "Alta nueva", tone: "ok", icon: UserPlus },
  UPDATED: { label: "Cambian sus datos", tone: "info", icon: PencilLine },
  SAME: { label: "Ya está igual", tone: "neutral", icon: Check },
  FAILED: { label: "Por corregir", tone: "bad", icon: TriangleAlert }
};

const COLUMNS: Column<Reviewed>[] = [
  {
    key: "person",
    title: "Persona",
    main: true,
    cell: ({ row, cells }) => (
      <Stack gap={0}>
        <Strong>{cells.name || "Sin nombre"}</Strong>
        <Soft small>{[`Renglón ${row}`, cells.employeeCode].filter(Boolean).join(" · ")}</Soft>
      </Stack>
    )
  },
  { key: "result", title: "Qué va a pasar", bare: true, full: true, cell: (row) => <Outcome of={row} /> },
  {
    key: "contact",
    title: "Celular y correo",
    cell: ({ cells: { phone, email } }) =>
      phone || email ? (
        <Stack gap={0}>
          {phone ? <span className={styles.phone}>{phoneText(phone)}</span> : null}
          {email ? <Soft small>{email}</Soft> : null}
        </Stack>
      ) : null
  },
  {
    key: "service",
    title: "Servicio y puesto",
    cell: ({ cells: { service, position } }) =>
      service || position ? (
        <Stack gap={0}>
          {service ? <span>{shortLabel(service)}</span> : null}
          {position ? <Soft small>{position}</Soft> : null}
        </Stack>
      ) : null
  }
];

function Outcome({ of: { result, message, warning } }: { of: Reviewed }) {
  const { label, tone, icon } = OUTCOME[result];
  return (
    <Stack gap={1}>
      <Row gap={2}>
        <Pill tone={tone} icon={icon}>
          {label}
        </Pill>
        {warning ? (
          <Pill tone="warn" icon={TriangleAlert}>
            Nombre repetido
          </Pill>
        ) : null}
      </Row>
      {result === "FAILED" || result === "UPDATED" ? <span>{message}</span> : null}
      {warning ? <span>{warning}</span> : null}
    </Stack>
  );
}

/** Qué columna se usó para cada dato, para notar de un vistazo si algo se leyó mal. */
function Understood({
  of: { table, columns },
  onColumns,
  leave,
  edited
}: {
  of: Draft;
  onColumns: () => void;
  leave: { label: string; run: () => void };
  edited: boolean;
}) {
  const titleOf = (at: number) => table.head?.[at] || `columna ${at + 1}`;
  const used = COLUMN_KINDS.flatMap(({ value, label }) => {
    const titles = columns.flatMap((kind, at) => (kind === value ? [titleOf(at)] : []));
    return titles.length > 0 ? [{ label, titles: titles.join(" y ") }] : [];
  });
  const unused = columns.flatMap((kind, at) => (kind === null && valuesOf(table, at).length > 0 ? [titleOf(at)] : []));
  const back = async () => {
    if (!edited || (await confirmAction({ title: `¿${leave.label}?`, body: "Lo que corregiste en esta lista se va a perder.", confirm: leave.label, danger: true }))) {
      leave.run();
    }
  };
  return (
    <Section
      title="Así se leyó tu lista"
      action={
        <>
          <Button size="sm" icon={Columns3} onClick={onColumns}>
            Cambiar columnas
          </Button>
          <Button size="sm" variant="quiet" onClick={() => void back()}>
            {leave.label}
          </Button>
        </>
      }
    >
      <Card tone="sunken">
        <Stack gap={3}>
          <dl className={styles.used}>
            {used.map(({ label, titles }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{titles}</dd>
              </div>
            ))}
          </dl>
          {unused.length > 0 ? <Soft small>No se toman en cuenta: {listText(unused, 5)}.</Soft> : null}
        </Stack>
      </Card>
    </Section>
  );
}
