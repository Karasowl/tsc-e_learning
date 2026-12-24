"use client";

/** Quién hizo qué y cuándo, con buscador, filtros y páginas. */
import { History, SearchX } from "lucide-react";
import type { AuditOptions, AuditRow, Page as PageOf } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useQuery } from "@/lib/router";
import { Button, Empty, Filters, Loaded, Page, PageHeader, Pager, Refreshing, SelectField, Soft, Stack } from "@/ui";
import { ActiveFilters } from "./ActiveFilters";
import { AuditDays } from "./AuditDays";
import { DateRange, dayBefore, monthPresets, rangeText, type Preset } from "./DateRange";

const IN_WINDOW = { actorId: "", action: "", from: "", to: "" };
const NO_FILTERS = { search: "", ...IN_WINDOW };

const presets = (): Preset[] => [
  { label: "Hoy", from: dayBefore(0), to: dayBefore(0) },
  { label: "Ayer", from: dayBefore(1), to: dayBefore(1) },
  { label: "Últimos 7 días", from: dayBefore(6), to: dayBefore(0) },
  ...monthPresets()
];

export default function AuditLog() {
  const [query, setQuery] = useQuery({ ...NO_FILTERS, page: "1" });
  const log = useApi<PageOf<AuditRow>>("/audit", query, { keep: true });
  const { data: options = { actors: [], actions: [] } } = useApi<AuditOptions>("/audit/options");
  const roomy = useMedia("(min-width: 768px)");
  const dated = Boolean(query.from || query.to);
  const active = [query.actorId, query.action, dated].filter(Boolean).length;
  const first = log.data?.items[0];
  const clear = () => setQuery(NO_FILTERS);
  return (
    <Page>
      <PageHeader title="Bitácora" lead="Quién hizo qué y cuándo." />
      <Stack gap={3}>
        <Filters
          search={{
            value: query.search,
            onChange: (search) => setQuery({ search }),
            label: "Buscar en la bitácora",
            placeholder: roomy ? "Persona, curso o folio" : "Buscar"
          }}
          active={active}
        >
          <SelectField
            hideLabel
            label="Quién lo hizo"
            empty="Cualquier persona"
            value={query.actorId}
            onChange={(actorId) => setQuery({ actorId })}
            options={options.actors.map(({ id, name }) => ({ value: id, label: name }))}
          />
          <SelectField
            hideLabel
            label="Qué hizo"
            empty="Todas las acciones"
            value={query.action}
            onChange={(action) => setQuery({ action })}
            options={options.actions.map(({ action, label }) => ({ value: action, label }))}
          />
          <DateRange value={query} presets={presets()} onChange={setQuery} />
        </Filters>
        <ActiveFilters
          onClear={() => setQuery(IN_WINDOW)}
          items={[
            query.actorId !== "" && {
              key: "actor",
              // Quien solo ha activado su cuenta no está entre las opciones, pero sus renglones traen su nombre.
              label: options.actors.find(({ id }) => id === query.actorId)?.name ?? first?.actorName ?? "Una persona",
              onRemove: () => setQuery({ actorId: "" })
            },
            query.action !== "" && {
              key: "action",
              label: options.actions.find(({ action }) => action === query.action)?.label ?? first?.actionLabel ?? "Una acción",
              onRemove: () => setQuery({ action: "" })
            },
            dated && { key: "dates", label: rangeText(query), onRemove: () => setQuery({ from: "", to: "" }) }
          ]}
        />
      </Stack>
      <Loaded
        of={log}
        empty={({ total }) =>
          total > 0 ? null : query.search ? (
            <Empty
              icon={SearchX}
              title={`Nada coincide con "${query.search}"`}
              action={<Button onClick={clear}>{active > 0 ? "Quitar filtros" : "Borrar búsqueda"}</Button>}
            >
              Prueba con el nombre de una persona, un curso, un servicio o un folio.
            </Empty>
          ) : active > 0 ? (
            <Empty icon={SearchX} title="Nada coincide con esos filtros" action={<Button onClick={clear}>Quitar filtros</Button>}>
              Quita alguno o escoge más días.
            </Empty>
          ) : (
            <Empty icon={History} title="Todavía no hay nada anotado">
              Aquí queda cada cambio en las personas, los cursos, los servicios y los permisos, con quién lo hizo y a qué hora.
            </Empty>
          )
        }
      >
        {(page) => (
          <Refreshing on={log.refreshing}>
            <Stack gap={4}>
              <Soft>{plural(page.total, "acción anotada", "acciones anotadas")}</Soft>
              <AuditDays rows={page.items} />
              <Pager of={page} onPage={(next) => setQuery({ page: String(next) })} noun={["acción", "acciones"]} />
            </Stack>
          </Refreshing>
        )}
      </Loaded>
    </Page>
  );
}
