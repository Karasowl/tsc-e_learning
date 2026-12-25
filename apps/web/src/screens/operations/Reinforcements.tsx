"use client";

/** A quién hay que reforzar hoy: quien lleva más días va primero, y lo propio va aparte. */
import { CircleCheck, Clock, History, SearchX } from "lucide-react";
import type { Page as PageOf, ReinforcementRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateShort, daysUntil, listText, percentText, plural, scoreText } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useQuery } from "@/lib/router";
import { useMe } from "@/lib/session";
import { courseName } from "@/parts/course";
import { CourseFilter, ServiceFilter } from "@/parts/filters";
import { weakTopics } from "@/parts/rows";
import {
  Button,
  type Column,
  cx,
  DataTable,
  Empty,
  Filters,
  Loaded,
  METHOD_LABEL,
  Page,
  PageHeader,
  Pager,
  PersonLine,
  Pill,
  Refreshing,
  Section,
  Soft,
  Stack,
  Strong,
  Tabs
} from "@/ui";
import styles from "./operations.module.css";
import { dayAndTime, together } from "./words";

/** Los pendientes van juntos: hay que verlos todos para saber por quién empezar. */
const ALL = 200;

export default function Reinforcements() {
  const [query, setQuery] = useQuery({ search: "", courseId: "", serviceId: "", vista: "pendientes", page: "1" });
  const { search, courseId, serviceId } = query;
  const history = query.vista === "historia";
  const roomy = useMedia("(min-width: 768px)");
  const pending = useApi<PageOf<ReinforcementRow>>("/reinforcements", { status: "PENDING", search, courseId, serviceId, pageSize: ALL }, { keep: true });
  const released = useApi<PageOf<ReinforcementRow>>(
    history ? "/reinforcements" : null,
    { status: "RELEASED", search, courseId, serviceId, page: query.page },
    { keep: true }
  );
  const list = history ? released : pending;
  const active = [courseId, serviceId].filter(Boolean).length;
  const nobody =
    search || active > 0 ? (
      <Empty
        icon={SearchX}
        title={search ? `Nadie coincide con "${search}"` : "Nadie coincide con esos filtros"}
        action={
          <Button onClick={() => setQuery({ search: "", courseId: "", serviceId: "" })}>{active > 0 ? "Quitar filtros" : "Borrar búsqueda"}</Button>
        }
      />
    ) : history ? (
      <Empty icon={History} title="Todavía no se libera ningún examen">
        Aquí van a quedar los refuerzos que ya se dieron, con quién los dio y qué se repasó.
      </Empty>
    ) : (
      <Empty icon={CircleCheck} title="Nadie está esperando refuerzo">
        Cuando alguien repruebe su examen va a salir aquí, con los temas que le fallaron.
      </Empty>
    );
  return (
    <Page width="wide">
      <PageHeader title="Refuerzos" lead="Reprobaron su examen. Refuérzalos en lo que les falló y libéralo para que lo presenten otra vez." />
      <Stack gap={5}>
        <Tabs
          label="Refuerzos"
          value={query.vista}
          onChange={(vista) => setQuery({ vista })}
          items={[
            { key: "pendientes", label: "Pendientes", icon: Clock, count: pending.data?.total },
            { key: "historia", label: "Ya liberados", icon: History }
          ]}
        >
          <Stack gap={5}>
            <Filters
              search={{ value: search, onChange: (next) => setQuery({ search: next }), label: "Buscar colaborador", placeholder: roomy ? "Nombre o número" : "Buscar" }}
              active={active}
              onClear={() => setQuery({ courseId: "", serviceId: "" })}
            >
              <CourseFilter value={courseId} onChange={(next) => setQuery({ courseId: next })} />
              <ServiceFilter value={serviceId} onChange={(next) => setQuery({ serviceId: next })} />
            </Filters>
            <Loaded of={list} empty={(page) => page.total === 0 && nobody}>
              {(page) => (
                <Refreshing on={list.refreshing}>
                  {history ? <Released page={page} onPage={(next) => setQuery({ page: String(next) })} /> : <Pending page={page} />}
                </Refreshing>
              )}
            </Loaded>
          </Stack>
        </Tabs>
      </Stack>
    </Page>
  );
}

const who: Column<ReinforcementRow> = {
  key: "person",
  title: "Colaborador",
  main: true,
  cell: (row) => <PersonLine person={row.person} detail={[row.person.employeeCode, row.service?.name].filter(Boolean).join(" · ")} />
};
const course: Column<ReinforcementRow> = { key: "course", title: "Curso", full: true, bare: true, cell: (row) => courseName(row.course.title) };

function Pending({ page }: { page: PageOf<ReinforcementRow> }) {
  const me = useMe();
  const mine = page.items.filter((row) => row.assignee?.id === me.id);
  const others = page.items.filter((row) => row.assignee?.id !== me.id);
  const cut = page.total - page.items.length;
  return (
    <Stack gap={6}>
      {mine.length > 0 ? (
        <Section title="Te tocan a ti" count={mine.length}>
          <PendingTable label="Te tocan a ti" rows={mine} mine />
        </Section>
      ) : null}
      {others.length > 0 ? (
        <Section title={mine.length > 0 ? "De los demás" : "Quién espera refuerzo"} count={others.length}>
          <PendingTable label="Refuerzos de los demás" rows={others} />
        </Section>
      ) : null}
      {cut > 0 ? <Soft>Faltan {plural(cut, "persona", "personas")} con menos días. Usa el buscador o los filtros para llegar a ellas.</Soft> : null}
    </Stack>
  );
}

function PendingTable({ rows, label, mine }: { rows: ReinforcementRow[]; label: string; mine?: boolean }) {
  return (
    <DataTable
      label={label}
      rows={rows}
      rowKey={(row) => row.id}
      href={(row) => `/gestion/refuerzos/${row.id}`}
      columns={[
        who,
        course,
        { key: "days", title: "Lleva", bare: true, cell: (row) => <Waiting days={row.daysOpen} /> },
        {
          key: "score",
          title: "Sacó",
          cell: (row) =>
            row.scorePercent === null ? null : (
              <>
                <span className={styles.big}>{scoreText(row.scorePercent)}</span>
                <Soft small>{together(` de ${percentText(row.passingPercent)}`)}</Soft>
              </>
            )
        },
        { key: "topics", title: "Le falla", full: true, cell: (row) => listText(weakTopics(row), 2) },
        { key: "owner", title: mine ? "Cita" : "Quién lo tiene", full: true, cell: (row) => <Owner row={row} hideName={mine ?? false} /> }
      ]}
    />
  );
}

const Waiting = ({ days }: { days: number }) => (
  <Pill tone={days >= 7 ? "bad" : days >= 3 ? "warn" : "neutral"} icon={Clock}>
    {days <= 0 ? "Desde hoy" : plural(days, "día", "días")}
  </Pill>
);

/** A quién le toca y para cuándo quedó. */
function Owner({ row, hideName }: { row: ReinforcementRow; hideName: boolean }) {
  const days = row.scheduledFor ? daysUntil(row.scheduledFor) : null;
  return (
    <Stack gap={0}>
      {hideName ? null : row.assignee ? <span>{row.assignee.name}</span> : <Soft>Nadie todavía</Soft>}
      {row.scheduledFor && days !== null ? (
        <span className={cx(days < 0 ? styles.late : days === 0 && styles.soon)}>
          {days < 0 ? "Era " : ""}
          {days < 0 ? dayAndTime(row.scheduledFor).toLowerCase() : dayAndTime(row.scheduledFor)}
        </span>
      ) : hideName ? (
        <Soft>Sin fecha</Soft>
      ) : null}
    </Stack>
  );
}

function Released({ page, onPage }: { page: PageOf<ReinforcementRow>; onPage: (page: number) => void }) {
  return (
    <Stack gap={4}>
      <DataTable
        label="Refuerzos ya liberados"
        rows={page.items}
        rowKey={(row) => row.id}
        href={(row) => `/gestion/refuerzos/${row.id}`}
        columns={[
          who,
          course,
          {
            key: "by",
            title: "Lo liberó",
            full: true,
            cell: (row) => (
              <Stack gap={0}>
                <Strong>{row.resolvedByName ?? "Sin nombre"}</Strong>
                <Soft small>{[row.resolvedAt && dateShort(row.resolvedAt), row.method && METHOD_LABEL[row.method]].filter(Boolean).join(" · ")}</Soft>
              </Stack>
            )
          },
          { key: "notes", title: "Qué se repasó", full: true, cell: (row) => (row.notes ? <span className={styles.note}>{row.notes}</span> : null) },
          { key: "days", title: "Esperó", cell: (row) => (row.daysOpen <= 0 ? "Menos de un día" : together(plural(row.daysOpen, "día", "días"))) }
        ]}
      />
      <Pager of={page} onPage={onPage} noun={["refuerzo", "refuerzos"]} />
    </Stack>
  );
}
