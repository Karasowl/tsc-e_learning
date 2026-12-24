"use client";

/** Capacitación en sitio: primero lo que falta cerrar, después lo de hoy y lo que viene. */
import { useEffect } from "react";
import { Ban, CalendarClock, CircleCheck, Plus, SearchX, UserCheck } from "lucide-react";
import type { Page as PageOf, SessionRow } from "@/lib/contract";
import { useApi, warm } from "@/lib/data";
import { minutesText, plural, timeText } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { sessionPath } from "@/lib/roll-call";
import { useQuery } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { CourseFilter, ServiceFilter } from "@/parts/filters";
import { DayTile, placeText } from "@/parts/rows";
import {
  Button,
  type Column,
  DataTable,
  Empty,
  Filters,
  Loaded,
  Page,
  PageHeader,
  Pager,
  Refreshing,
  Row,
  Section,
  Soft,
  Stack,
  Strong,
  Tabs
} from "@/ui";
import { dayName, momentOf, type SessionMoment } from "./words";

const TABS = [
  { key: "SCHEDULED", label: "Pendientes", icon: CalendarClock },
  { key: "DONE", label: "Realizadas", icon: CircleCheck },
  { key: "CANCELLED", label: "Canceladas", icon: Ban }
] as const;

/** Las pendientes van todas juntas: hay que verlas para saber cuál falta cerrar. */
const ALL = 200;
/** Cuántas listas se dejan guardadas en el teléfono. */
const AT_HAND = 10;

const NOTHING = {
  SCHEDULED: ["No hay capacitaciones pendientes", "Aquí salen las que vienen y las que falta cerrar."],
  DONE: ["Todavía no se cierra ninguna capacitación", "Cuando pases lista y la cierres, queda aquí con quién asistió."],
  CANCELLED: ["No se ha cancelado ninguna", "Si algún día cancelas una, queda aquí."]
} as const;

export default function Sessions() {
  const me = useMe();
  const [query, setQuery] = useQuery({ status: "SCHEDULED", courseId: "", serviceId: "", page: "1" });
  const { courseId, serviceId } = query;
  const status = TABS.find((tab) => tab.key === query.status)?.key ?? "SCHEDULED";
  const pending = status === "SCHEDULED";
  const sessions = useApi<PageOf<SessionRow>>(
    "/sessions",
    { status, courseId, serviceId, ...(pending ? { pageSize: ALL } : { page: query.page }) },
    { keep: true }
  );
  const active = [courseId, serviceId].filter(Boolean).length;
  const [title, text] = NOTHING[status];
  const schedule = can(me, "TRAINING_RELEASE") ? (
    <Button variant="primary" icon={Plus} href="/gestion/sesiones/nueva">
      Programar capacitación
    </Button>
  ) : null;
  // Lo que ya está a la vista es de otra pestaña hasta que llega lo nuevo: no se mezclan.
  const items = sessions.data?.items.filter((session) => session.status === status);
  return (
    <Page width="wide">
      <PageHeader
        title="Capacitación en sitio"
        lead={schedule ? "Prográmala, pasa lista ese día y ciérrala para que les cuente a quienes asistieron." : "Lo que viene, lo que falta cerrar y quién asistió."}
        actions={schedule}
      />
      <Stack gap={5}>
        <Tabs label="Capacitaciones" items={TABS} value={status} onChange={(next) => setQuery({ status: next })}>
          <Stack gap={5}>
            <Filters active={active} onClear={() => setQuery({ courseId: "", serviceId: "" })}>
              <CourseFilter value={courseId} onChange={(next) => setQuery({ courseId: next })} />
              <ServiceFilter value={serviceId} onChange={(next) => setQuery({ serviceId: next })} />
            </Filters>
            <Loaded
              of={sessions}
              empty={(page) =>
                page.total === 0 &&
                (active > 0 ? (
                  <Empty icon={SearchX} title="Ninguna coincide con esos filtros" action={<Button onClick={() => setQuery({ courseId: "", serviceId: "" })}>Quitar filtros</Button>} />
                ) : (
                  <Empty icon={TABS.find((tab) => tab.key === status)!.icon} title={title}>
                    {text}
                  </Empty>
                ))
              }
            >
              {(page) => (
                <Refreshing on={sessions.refreshing}>
                  {pending ? (
                    <Pending rows={items ?? []} hidden={page.total - page.items.length} />
                  ) : (
                    <Stack gap={4}>
                      <SessionsTable label={status === "DONE" ? "Capacitaciones realizadas" : "Capacitaciones canceladas"} rows={items ?? []} />
                      <Pager of={page} onPage={(next) => setQuery({ page: String(next) })} noun={["capacitación", "capacitaciones"]} />
                    </Stack>
                  )}
                </Refreshing>
              )}
            </Loaded>
          </Stack>
        </Tabs>
      </Stack>
    </Page>
  );
}

const GROUPS: Array<{ moment: SessionMoment; title: string; lead?: string }> = [
  { moment: "LATE", title: "Falta cerrar", lead: "Ya pasaron. Mientras no se cierren, no le cuentan a nadie." },
  { moment: "TODAY", title: "Hoy" },
  { moment: "COMING", title: "Lo que viene" }
];

function Pending({ rows, hidden }: { rows: SessionRow[]; hidden: number }) {
  const me = useMe();
  const now = useNow(60_000);
  // Aquí hay señal y en el servicio tal vez no: la lista de hoy se queda en el teléfono desde ahora.
  const atHand = can(me, "TRAINING_RELEASE")
    ? rows
        .filter((session) => momentOf(session, now) !== "COMING")
        .slice(0, AT_HAND)
        .map((session) => session.id)
        .join()
    : "";
  useEffect(() => {
    for (const id of atHand.split(",").filter(Boolean)) {
      void warm(sessionPath(id));
    }
  }, [atHand]);
  return (
    <Stack gap={6}>
      {GROUPS.map(({ moment, title, lead }) => {
        const found = rows.filter((session) => momentOf(session, now) === moment);
        return found.length > 0 ? (
          <Section key={moment} title={title} count={found.length} lead={lead}>
            <SessionsTable label={title} rows={found} take={moment !== "COMING"} />
          </Section>
        ) : null;
      })}
      {hidden > 0 ? <Soft>Hay {plural(hidden, "capacitación más adelante", "capacitaciones más adelante")}. Usa los filtros para llegar a ellas.</Soft> : null}
    </Stack>
  );
}

const pathOf = (session: SessionRow) => `/gestion/sesiones/${session.id}`;
/** "1 h 30 min" no se parte en dos renglones. */
const lasts = (minutes: number) => minutesText(minutes).replaceAll(" ", "\u00a0");

const columns: ReadonlyArray<Column<SessionRow>> = [
  {
    key: "title",
    title: "Capacitación",
    main: true,
    cell: (session) => (
      <Row gap={3} tight>
        <DayTile date={session.startsAt} off={session.status !== "SCHEDULED"} />
        <Stack gap={0}>
          <Strong>{session.title}</Strong>
          {session.course && session.course.title !== session.title ? <Soft small>{session.course.title}</Soft> : null}
        </Stack>
      </Row>
    )
  },
  {
    key: "when",
    title: "Cuándo",
    cell: (session) => (
      <Stack gap={0}>
        <span>{dayName(session.startsAt)}</span>
        <Soft small>{[timeText(session.startsAt), session.durationMin && lasts(session.durationMin)].filter(Boolean).join(" · ")}</Soft>
      </Stack>
    )
  },
  {
    key: "where",
    title: "Dónde",
    cell: (session) =>
      session.service || placeText(session) ? (
        <Stack gap={0}>
          <span>{session.service?.name ?? placeText(session)}</span>
          {session.service && placeText(session) ? <Soft small>{placeText(session)}</Soft> : null}
        </Stack>
      ) : null
  },
  { key: "instructor", title: "La da", cell: (session) => session.instructor?.name ?? <Soft>Falta escoger</Soft> },
  {
    key: "people",
    title: "Gente",
    cell: ({ status, people, attended }) =>
      people === 0 ? (
        <Soft>Nadie todavía</Soft>
      ) : status === "DONE" || attended > 0 ? (
        `${attended} de ${plural(people, "asistió", "asistieron")}`
      ) : (
        plural(people, "invitado", "invitados")
      )
  }
];

function SessionsTable({ label, rows, take }: { label: string; rows: SessionRow[]; /** Ya se puede pasar lista. */ take?: boolean }) {
  const me = useMe();
  return (
    <DataTable
      label={label}
      rows={rows}
      rowKey={(session) => session.id}
      href={pathOf}
      columns={columns}
      {...(take && can(me, "TRAINING_RELEASE")
        ? {
            actions: (session: SessionRow) => (
              <Button size="sm" icon={UserCheck} href={pathOf(session)}>
                Pasar lista
              </Button>
            )
          }
        : {})}
    />
  );
}
