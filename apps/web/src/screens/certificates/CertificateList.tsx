"use client";

/** Todas las constancias: encontrar una, ver en qué va cada papel e imprimir o marcar varias juntas. */
import { useState } from "react";
import { Award, Ban, SearchX } from "lucide-react";
import { api } from "@/lib/api";
import type { CertificateRow, CertificatesPage, CertificateService, CertificateStage, CourseOption } from "@/lib/contract";
import { useAction, useApi } from "@/lib/data";
import { plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useQuery } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { ClientFilter, CourseFilter, ServiceFilter } from "@/parts/filters";
import { Button, Empty, Filters, Loaded, Pager, Refreshing, Row, Soft, STAGE, Stack } from "@/ui";
import { ActiveFilters } from "../control/ActiveFilters";
import { DateRange, monthPresets, rangeText } from "../control/DateRange";
import { StateFilter } from "../control/StateFilter";
import { CertificateActions } from "./CertificateActions";
import { CertificateDialog } from "./CertificateDialog";
import { CertificateTable } from "./CertificateTable";

const IN_WINDOW = { clientId: "", serviceId: "", courseId: "", from: "", to: "" };
const NO_FILTERS = { search: "", stage: "", status: "", ...IN_WINDOW };
type Query = typeof NO_FILTERS;

type View = "" | CertificateStage | "REVOKED";
const VIEWS: Array<{ key: CertificateStage | "REVOKED"; label: string; none: string }> = [
  { key: "ISSUED", label: "Por imprimir", none: "No hay ninguna por imprimir" },
  { key: "PRINTED", label: "Impresas", none: "Ninguna está esperando firma" },
  { key: "SIGNED", label: "Firmadas", none: "Ninguna está esperando que la entreguen" },
  { key: "DELIVERED", label: "Entregadas", none: "Todavía no se entrega ninguna" },
  { key: "REVOKED", label: "Revocadas", none: "Ninguna está revocada" }
];
const REVOKED_LOOK = { label: "Revocada", tone: "bad", icon: Ban } as const;

/** Lo más que se imprime en un solo archivo. */
const PICK_MAX = 100;

export function CertificateList() {
  const [query, setQuery] = useQuery({ ...NO_FILTERS, page: "1" });
  const { page: _page, ...filters } = query;
  const certificates = useApi<CertificatesPage>("/certificates", query, { keep: true });
  const names = useNames(query, certificates.data?.items);
  const roomy = useMedia("(min-width: 768px)");
  const { counts } = certificates.data ?? {};
  const view = query.status || query.stage;
  const dated = Boolean(query.from || query.to);
  const without = (patch: Partial<Query>) => () => setQuery(patch);
  return (
    <Stack gap={4}>
      <StateFilter<View>
        label="En qué va"
        value={view}
        onChange={(next) => setQuery(next === "REVOKED" ? { status: "REVOKED", stage: "" } : { status: "", stage: next === view ? "" : next })}
        items={[
          { key: "", label: "Todas", count: counts && Object.values(counts).reduce((sum, count) => sum + count, 0) },
          ...VIEWS.map(({ key, label }) => ({ key, label, look: key === "REVOKED" ? REVOKED_LOOK : STAGE[key], count: counts?.[key] }))
        ]}
      />
      <Stack gap={3}>
        <Filters
          search={{
            value: query.search,
            onChange: (search) => setQuery({ search }),
            label: "Buscar por persona, folio o curso",
            placeholder: roomy ? "Persona, folio o curso" : "Persona o folio"
          }}
          active={[query.clientId, query.serviceId, query.courseId, dated].filter(Boolean).length}
        >
          <ClientFilter from="/certificates/services" value={query.clientId} onChange={(clientId) => setQuery({ clientId, serviceId: "" })} />
          <ServiceFilter from="/certificates/services" value={query.serviceId} onChange={(serviceId) => setQuery({ serviceId })} clientId={query.clientId} />
          <CourseFilter value={query.courseId} onChange={(courseId) => setQuery({ courseId })} />
          <DateRange value={query} presets={monthPresets()} onChange={setQuery} />
        </Filters>
        <ActiveFilters
          onClear={without(IN_WINDOW)}
          items={[
            query.clientId !== "" && { key: "client", label: names.client, onRemove: without({ clientId: "" }) },
            query.serviceId !== "" && { key: "service", label: names.service, onRemove: without({ serviceId: "" }) },
            query.courseId !== "" && { key: "course", label: names.course, onRemove: without({ courseId: "" }) },
            dated && { key: "dates", label: `Emitidas: ${rangeText(query)}`, onRemove: without({ from: "", to: "" }) }
          ]}
        />
      </Stack>
      <Loaded of={certificates} empty={({ total }) => total === 0 && <None query={filters} onClear={without(NO_FILTERS)} />}>
        {(page) => (
          <Refreshing on={certificates.refreshing}>
            <Results page={page} filters={filters} onPage={(next) => setQuery({ page: String(next) })} />
          </Refreshing>
        )}
      </Loaded>
    </Stack>
  );
}

function Results({ page, filters, onPage }: { page: CertificatesPage; filters: Query; onPage: (page: number) => void }) {
  const issues = can(useMe(), "CERTIFICATES_ISSUE");
  const [open, setOpen] = useState<CertificateRow | null>(null);
  // Se guarda el renglón completo: así se puede escoger en una página, cambiar de filtro y seguir escogiendo.
  const [picked, setPicked] = useState<ReadonlyMap<string, CertificateRow>>(new Map());
  const fresh = new Map(page.items.map((row) => [row.id, row]));
  const chosen = [...picked.values()].map((row) => fresh.get(row.id) ?? row).filter((row) => row.status === "ISSUED");
  const pick = (rows: CertificateRow[]) => setPicked(new Map(rows.map((row) => [row.id, row])));

  const { REVOKED: _revoked, ...counts } = page.counts;
  const available = filters.status === "REVOKED" ? 0 : filters.stage ? page.total : Object.values(counts).reduce((sum, count) => sum + count, 0);
  const most = Math.min(available, PICK_MAX);
  const pickAll = useAction(() => api.get<CertificatesPage>("/certificates", { ...filters, status: "ISSUED", pageSize: PICK_MAX }), {
    onDone: ({ items }) => pick(items)
  });
  return (
    <Stack gap={4}>
      {issues ? (
        <Row between>
          <Soft>{plural(page.total, "constancia", "constancias")}</Soft>
          {most > 1 && chosen.length < most ? (
            <Button size="sm" variant="quiet" busy={pickAll.busy} onClick={() => void pickAll.run()}>
              {available > PICK_MAX ? `Escoger las primeras ${PICK_MAX}` : `Escoger las ${most}`}
            </Button>
          ) : null}
        </Row>
      ) : null}
      <CertificateTable
        rows={page.items}
        onOpen={setOpen}
        {...(issues
          ? {
              selected: new Set(chosen.map((row) => row.id)),
              onSelect: (ids: Set<string>) => pick([...new Map([...chosen, ...page.items].map((row) => [row.id, row])).values()].filter((row) => ids.has(row.id)))
            }
          : {})}
      />
      <Pager of={page} onPage={onPage} noun={["constancia", "constancias"]} />
      {issues ? <CertificateActions rows={chosen} onClear={() => pick([])} onKeep={pick} /> : null}
      {open ? <CertificateDialog key={open.id} of={open} onOpen={setOpen} onClose={() => setOpen(null)} /> : null}
    </Stack>
  );
}

/** Cómo se llama cada filtro puesto. Son las mismas listas de los campos: no se piden otra vez. */
function useNames(query: Query, rows: CertificateRow[] = []) {
  const { data: services = [] } = useApi<CertificateService[]>("/certificates/services");
  const { data: courses = [] } = useApi<CourseOption[]>("/admin/courses/options", { give: 1 });
  return {
    client: services.find((service) => service.client?.id === query.clientId)?.client?.name ?? "Un cliente",
    service: services.find((service) => service.id === query.serviceId)?.name ?? "Un servicio",
    // Un curso archivado ya no está entre las opciones, pero sus renglones traen su nombre.
    course: [...courses, ...rows.map((row) => row.course)].find((course) => course.id === query.courseId)?.title ?? "Un curso"
  };
}

function None({ query: { search, stage, status, ...others }, onClear }: { query: Query; onClear: () => void }) {
  const filtered = Object.values(others).some(Boolean);
  if (search) {
    return (
      <Empty
        icon={SearchX}
        title={`Nada coincide con "${search}"`}
        action={<Button onClick={onClear}>{filtered || stage || status ? "Quitar filtros" : "Borrar búsqueda"}</Button>}
      >
        Prueba con su nombre, su número de empleado o el folio que viene en el papel.
      </Empty>
    );
  }
  if (filtered) {
    return (
      <Empty icon={SearchX} title="Ninguna coincide con esos filtros" action={<Button onClick={onClear}>Quitar filtros</Button>}>
        Quita alguno para ver más constancias.
      </Empty>
    );
  }
  const view = VIEWS.find((item) => item.key === (status || stage));
  if (view) {
    return <Empty icon={Award} title={view.none} action={<Button onClick={onClear}>Ver todas</Button>} />;
  }
  return (
    <Empty icon={Award} title="Todavía no hay constancias">
      Salen solas cuando alguien acredita un curso. Aquí las vas a imprimir y a anotar a quién ya se le entregó la suya.
    </Empty>
  );
}
