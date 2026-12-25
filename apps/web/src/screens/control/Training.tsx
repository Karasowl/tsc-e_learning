"use client";

/** Cómo va cada persona en cada curso, con todos los filtros, su resumen y su Excel. */
import { BookPlus, CircleCheck, ClipboardList, FileSpreadsheet, SearchX } from "lucide-react";
import type { AssignmentRow, CourseOption, PersonOption, ServiceRow, TrainingReport } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { percentText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useQuery } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { DownloadButton } from "@/parts/files";
import { ClientFilter, CourseFilter, InstructorFilter, ServiceFilter } from "@/parts/filters";
import { Button, Empty, Filters, Loaded, Page, PageHeader, Pager, Refreshing, Soft, Stack } from "@/ui";
import { viewOf } from "../operations/assignment-views";
import { StatusFilter } from "../operations/StatusFilter";
import { ActiveFilters } from "./ActiveFilters";
import { DateRange, monthPresets, rangeText } from "./DateRange";
import { TrainingSummary } from "./TrainingSummary";
import { TrainingTable } from "./TrainingTable";

const IN_WINDOW = { clientId: "", serviceId: "", courseId: "", teacherId: "", from: "", to: "" };
const NO_FILTERS = { search: "", status: "", ...IN_WINDOW };
type Query = typeof NO_FILTERS;

export default function Training() {
  const [query, setQuery] = useQuery({ ...NO_FILTERS, page: "1" });
  const { page: _page, ...filters } = query;
  const report = useApi<TrainingReport>("/reports/training", query, { keep: true });
  const names = useNames(query, report.data?.items);
  const roomy = useMedia("(min-width: 768px)");
  const dated = Boolean(query.from || query.to);
  const without = (patch: Partial<Query>) => () => setQuery(patch);
  return (
    <Page width="wide">
      <PageHeader
        title="Reporte de capacitación"
        lead="Cómo va cada persona en cada curso. El Excel trae la lista completa con los filtros que pongas."
        actions={
          <DownloadButton variant="primary" icon={FileSpreadsheet} path="/reports/training/export.xlsx" query={filters} disabled={!report.data?.total}>
            Descargar en Excel
          </DownloadButton>
        }
      />
      <StatusFilter counts={report.data?.counts} value={query.status} onChange={(status) => setQuery({ status })} />
      <Stack gap={3}>
        <Filters
          search={{
            value: query.search,
            onChange: (search) => setQuery({ search }),
            label: "Buscar persona o curso",
            placeholder: roomy ? "Persona o curso" : "Buscar"
          }}
          active={[query.clientId, query.serviceId, query.courseId, query.teacherId, dated].filter(Boolean).length}
        >
          <ClientFilter value={query.clientId} onChange={(clientId) => setQuery({ clientId, serviceId: "" })} />
          <ServiceFilter value={query.serviceId} onChange={(serviceId) => setQuery({ serviceId })} clientId={query.clientId} />
          <CourseFilter value={query.courseId} onChange={(courseId) => setQuery({ courseId })} />
          <DateRange value={query} presets={monthPresets()} onChange={setQuery} />
          <InstructorFilter value={query.teacherId} onChange={(teacherId) => setQuery({ teacherId })} />
        </Filters>
        <ActiveFilters
          onClear={without(IN_WINDOW)}
          items={[
            query.clientId !== "" && { key: "client", label: names.client, onRemove: without({ clientId: "" }) },
            query.serviceId !== "" && { key: "service", label: names.service, onRemove: without({ serviceId: "" }) },
            query.courseId !== "" && { key: "course", label: names.course, onRemove: without({ courseId: "" }) },
            dated && { key: "dates", label: rangeText(query), onRemove: without({ from: "", to: "" }) },
            query.teacherId !== "" && { key: "teacher", label: `Imparte ${names.teacher}`, onRemove: without({ teacherId: "" }) }
          ]}
        />
      </Stack>
      <Loaded of={report} empty={({ total }) => total === 0 && <Nobody query={filters} onClear={without(NO_FILTERS)} />}>
        {(data) => (
          <Refreshing on={report.refreshing}>
            <Stack gap={5}>
              {/* Con un solo estado, el cumplimiento siempre saldría en cero o en cien. */}
              {query.status ? null : <TrainingSummary of={data} />}
              <Stack gap={2}>
                <Heading of={data} query={filters} />
                <TrainingTable rows={data.items} />
              </Stack>
              <Pager of={data} onPage={(next) => setQuery({ page: String(next) })} noun={["asignación", "asignaciones"]} />
            </Stack>
          </Refreshing>
        )}
      </Loaded>
    </Page>
  );
}

/** Cómo se llama cada filtro puesto. Son las mismas listas de los campos: no se piden otra vez. */
function useNames(query: Query, rows: AssignmentRow[] = []) {
  const { data: services = [] } = useApi<ServiceRow[]>("/services");
  const { data: courses = [] } = useApi<CourseOption[]>("/admin/courses/options", { give: 1 });
  const { data: teachers = [] } = useApi<PersonOption[]>("/people/options", { role: "TEACHER", limit: 100 });
  return {
    client: services.find((service) => service.client?.id === query.clientId)?.client?.name ?? "Un cliente",
    service: services.find((service) => service.id === query.serviceId)?.name ?? "Un servicio",
    // Un curso archivado ya no está entre las opciones, pero sus renglones traen su nombre.
    course: [...courses, ...rows.map((row) => row.course)].find((course) => course.id === query.courseId)?.title ?? "Un curso",
    teacher: teachers.find((person) => person.id === query.teacherId)?.name ?? "otra persona"
  };
}

/** Cuántas son y qué hay que saber de ellas para no leerlas mal. */
function Heading({ of: { total, summary }, query }: { of: TrainingReport; query: Query }) {
  const notes = [
    query.status === "OVERDUE" && "Quien reprobó y espera refuerzo no sale aquí aunque se le haya pasado el plazo: está en Por reforzar.",
    (query.from || query.to) && "La fecha es la del día que acreditó. Mientras no acredite, la del día que se le asignó el curso."
  ];
  return (
    <div>
      <Soft>
        {[
          plural(total, "asignación", "asignaciones"),
          query.status && `de ${plural(summary.people, "colaborador", "colaboradores")}`,
          query.status && summary.averageScore !== null && `con ${percentText(summary.averageScore)} de calificación promedio`
        ]
          .filter(Boolean)
          .join(" ")}
      </Soft>
      {notes.map((note) =>
        note ? (
          <div key={note}>
            <Soft small>{note}</Soft>
          </div>
        ) : null
      )}
    </div>
  );
}

function Nobody({ query: { search, status, ...others }, onClear }: { query: Query; onClear: () => void }) {
  const me = useMe();
  const filtered = Object.values(others).some(Boolean);
  if (search) {
    return (
      <Empty
        icon={SearchX}
        title={`Nada coincide con "${search}"`}
        action={<Button onClick={onClear}>{filtered || status ? "Quitar filtros" : "Borrar búsqueda"}</Button>}
      >
        Prueba con el nombre, el número de empleado o el curso.
      </Empty>
    );
  }
  if (filtered) {
    return (
      <Empty icon={SearchX} title="Nadie coincide con esos filtros" action={<Button onClick={onClear}>Quitar filtros</Button>}>
        Quita alguno para ver a más personas.
      </Empty>
    );
  }
  if (status) {
    return <Empty icon={CircleCheck} title={viewOf({ status, due: "" }).none} action={<Button onClick={onClear}>Ver el reporte completo</Button>} />;
  }
  return (
    <Empty
      icon={ClipboardList}
      title="Todavía no hay cursos asignados"
      action={
        can(me, "ASSIGNMENTS_MANAGE") ? (
          <Button icon={BookPlus} href="/gestion/asignaciones">
            Asignar el primero
          </Button>
        ) : null
      }
    >
      Aquí vas a ver cómo va cada persona en cada curso, y lo vas a poder descargar en Excel.
    </Empty>
  );
}
