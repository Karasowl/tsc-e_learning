"use client";

/** Quién va mal en sus cursos y qué hacer con ellos. Se puede entrar ya filtrado desde el tablero. */
import { useState } from "react";
import { BookPlus, CircleCheck, ClipboardList, Hammer, MapPin, SearchX, X } from "lucide-react";
import { api, type Query } from "@/lib/api";
import type { AssignmentRow, AssignmentsPage } from "@/lib/contract";
import { useAction, useApi } from "@/lib/data";
import { numberText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useQuery, useTitle } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { AssignDialog, AssignmentsTable, useAssignmentActions } from "@/parts/assignments";
import { CourseFilter, ServiceFilter } from "@/parts/filters";
import {
  BulkBar,
  Button,
  Empty,
  Filters,
  Loaded,
  Menu,
  Page,
  PageHeader,
  Pager,
  Refreshing,
  Row,
  SelectField,
  Soft,
  Stack,
  toast,
  type MenuItem
} from "@/ui";
import { viewOf } from "./assignment-views";
import { StatusFilter } from "./StatusFilter";

const NO_FILTERS = { status: "", due: "", courseId: "", serviceId: "", userId: "" };
/** Lo más que la API cambia de una vez. */
const MOST = 1000;
const BATCH = 200;

/** Todos los renglones de un filtro, no solo los de la página que se ve. */
async function everyRow(filters: Query): Promise<AssignmentRow[]> {
  const rows: AssignmentRow[] = [];
  for (let page = 1; ; page += 1) {
    const { items, total } = await api.get<AssignmentsPage>("/assignments", { ...filters, page, pageSize: BATCH });
    rows.push(...items);
    if (!items.length || rows.length >= Math.min(total, MOST)) {
      return rows;
    }
  }
}

export default function Assignments() {
  const me = useMe();
  const [query, setQuery] = useQuery({ search: "", ...NO_FILTERS, page: "1" });
  const list = useApi<AssignmentsPage>("/assignments", query, { keep: true });
  const [assigning, setAssigning] = useState(false);
  const manages = can(me, "ASSIGNMENTS_MANAGE");
  const roomy = useMedia("(min-width: 768px)");
  const view = viewOf(query);
  useTitle(view.title);

  const { search, page: _page, ...filters } = query;
  const inWindow = [query.courseId, query.serviceId, query.due].filter(Boolean).length;
  const clear = () => setQuery({ ...NO_FILTERS, search: "" });
  const person = list.data?.items.find((row) => row.person.id === query.userId)?.person.name;
  return (
    <Page width="wide">
      <PageHeader
        title={view.title}
        lead={view.lead}
        actions={
          manages ? (
            <Button variant="primary" icon={BookPlus} onClick={() => setAssigning(true)}>
              Asignar curso
            </Button>
          ) : null
        }
      />
      <StatusFilter counts={list.data?.counts} value={query.status} onChange={(status) => setQuery({ status })} />
      <Stack gap={3}>
        <Filters
          search={{ value: search, onChange: (next) => setQuery({ search: next }), label: "Buscar persona o curso", placeholder: roomy ? "Persona o curso" : "Buscar" }}
          active={inWindow}
          onClear={() => setQuery({ courseId: "", serviceId: "", due: "" })}
        >
          <CourseFilter value={query.courseId} onChange={(courseId) => setQuery({ courseId })} />
          <ServiceFilter value={query.serviceId} onChange={(serviceId) => setQuery({ serviceId })} />
          <SelectField
            hideLabel
            label="Fechas"
            empty="Cualquier fecha"
            value={query.due}
            onChange={(due) => setQuery({ due })}
            options={[
              { value: "WEEK", label: "Plazo que vence en 7 días" },
              { value: "EXPIRING", label: "Acreditación por vencer" }
            ]}
          />
        </Filters>
        {query.userId ? (
          <Button size="sm" iconEnd={X} onClick={() => setQuery({ userId: "" })}>
            Solo {person ?? "una persona"}
          </Button>
        ) : null}
      </Stack>
      <Loaded
        of={list}
        empty={(page) =>
          page.total === 0 && (
            <Nobody
              search={search}
              filtered={Object.values(filters).some(Boolean)}
              // Solo el estado o las fechas: que no haya nadie es buena noticia.
              good={!search && !query.courseId && !query.serviceId && !query.userId ? view.none : null}
              onClear={clear}
              onAssign={manages ? () => setAssigning(true) : null}
            />
          )
        }
      >
        {(page) => (
          <Refreshing on={list.refreshing}>
            <Rows key={Object.values(filters).join("|")} page={page} filters={{ ...filters, search }} onPage={(next) => setQuery({ page: String(next) })} />
          </Refreshing>
        )}
      </Loaded>
      {assigning ? <AssignDialog onClose={() => setAssigning(false)} /> : null}
    </Page>
  );
}

/** Lo que sigue según cómo va cada quien, además de lo que siempre se le puede hacer. */
function nextStep(row: AssignmentRow): MenuItem {
  if (row.status === "REINFORCEMENT") {
    return { label: "Ver su refuerzo", icon: Hammer, href: `/gestion/refuerzos?search=${encodeURIComponent(row.person.name)}` };
  }
  if (row.status === "WAITING_SESSION") {
    const service = row.service ? `&serviceId=${row.service.id}` : "";
    return { label: "Programar capacitación en sitio", icon: MapPin, href: `/gestion/sesiones/nueva?courseId=${row.course.id}${service}` };
  }
  return null;
}

/** La tabla con lo escogido. Se conserva al cambiar de página y se suelta al cambiar de filtro. */
function Rows({ page, filters, onPage }: { page: AssignmentsPage; filters: Query; onPage: (page: number) => void }) {
  const me = useMe();
  const [picked, setPicked] = useState<ReadonlyMap<string, AssignmentRow>>(new Map());
  const chosen = [...picked.values()];
  const pick = (rows: AssignmentRow[]) => {
    const unique = new Map(rows.map((row) => [row.id, row]));
    setPicked(new Map([...unique].slice(0, MOST)));
  };
  const actions = useAssignmentActions(() => pick([]));
  const all = useAction(() => everyRow(filters), {
    onDone: (rows) => {
      // Se suman a las que ya había escogido con otra búsqueda.
      pick([...chosen, ...rows]);
      if (page.total > MOST) {
        toast.info(`Se escogieron las primeras ${numberText(MOST)}. Haz el cambio y sigue con las que faltan.`);
      }
    }
  });
  const everyone = picked.size >= MOST || (picked.size >= page.total && page.items.every((row) => picked.has(row.id)));
  const releases = can(me, "TRAINING_RELEASE");
  const selects = releases || can(me, "ASSIGNMENTS_MANAGE");
  return (
    <Stack gap={4}>
      <Stack gap={2}>
        <Row between>
          <Soft>{plural(page.total, "asignación", "asignaciones")}</Soft>
          {selects && page.total > 1 ? (
            everyone ? (
              <Button variant="quiet" size="sm" onClick={() => pick([])}>
                No escoger ninguna
              </Button>
            ) : (
              <Button variant="quiet" size="sm" busy={all.busy} onClick={() => void all.run()}>
                Escoger las {numberText(Math.min(page.total, MOST))}
              </Button>
            )
          ) : null}
        </Row>
        <AssignmentsTable
          rows={page.items}
          {...(selects
            ? {
                selected: new Set(picked.keys()),
                onSelect: (next: Set<string>) => pick([...chosen, ...page.items].filter((row) => next.has(row.id))),
                menu: (row: AssignmentRow) => (
                  <Menu label={`Acciones para ${row.person.name}`} items={[releases && nextStep(row), ...actions.menu([row])]} />
                )
              }
            : {})}
        />
      </Stack>
      {page.total > page.pageSize || page.page > 1 ? <Pager of={page} onPage={onPage} noun={["asignación", "asignaciones"]} /> : null}
      <BulkBar count={picked.size} noun={["escogida", "escogidas"]} onClear={() => pick([])}>
        {actions.bulk(chosen)}
      </BulkBar>
      {actions.dialog}
    </Stack>
  );
}

function Nobody({
  search,
  filtered,
  good,
  onClear,
  onAssign
}: {
  search: string;
  filtered: boolean;
  /** Qué decir cuando no hay nadie en ese estado. Null si también hay otros filtros. */
  good: string | null;
  onClear: () => void;
  onAssign: (() => void) | null;
}) {
  if (search) {
    return (
      <Empty icon={SearchX} title={`Nada coincide con "${search}"`} action={<Button onClick={onClear}>{filtered ? "Quitar filtros" : "Borrar búsqueda"}</Button>}>
        Prueba con el nombre, el número de empleado o el curso.
      </Empty>
    );
  }
  if (filtered) {
    return good ? (
      <Empty icon={CircleCheck} title={good} action={<Button onClick={onClear}>Ver todas las asignaciones</Button>} />
    ) : (
      <Empty icon={SearchX} title="Nadie coincide con esos filtros" action={<Button onClick={onClear}>Quitar filtros</Button>}>
        Quita alguno para ver a más personas.
      </Empty>
    );
  }
  return (
    <Empty
      icon={ClipboardList}
      title="Todavía no hay cursos asignados"
      action={
        onAssign ? (
          <Button icon={BookPlus} onClick={onAssign}>
            Asignar el primero
          </Button>
        ) : null
      }
    >
      Aquí vas a ver a cada persona con sus cursos, cómo va y cuándo se le vence el plazo.
    </Empty>
  );
}
