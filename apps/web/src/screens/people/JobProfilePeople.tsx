"use client";

/** Quién sigue para un puesto: del más listo al que más le falta. */
import { useState } from "react";
import { BookPlus, Milestone, Pencil, SearchX, TrendingUp, UserCheck, Users } from "lucide-react";
import type { CourseRef, JobProfile, ProfileReadiness } from "@/lib/contract";
import { useApi, type Loadable } from "@/lib/data";
import { listText, normalize, scoreText } from "@/lib/format";
import { useQuery } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { BulkBar, Button, type Column, DataTable, Empty, Filters, Loaded, PageHeader, Pager, PersonLine, Refreshing, Soft, Stack, StepsMeter } from "@/ui";
import { candidates, isReady, openCourses, stepBefore } from "./job-profile-words";
import { usePromotion } from "./promotion";

const BACK = { href: "/gestion/puestos", label: "Puestos" };
const PAGE = 30;

/** Lo que le falta y todavía no tiene en su lista. */
const toAssign = (person: ProfileReadiness): CourseRef[] => person.missing.filter((course) => !course.assigned);

export function JobProfilePeople({ id, profiles, onEdit }: { id: string; profiles: Loadable<JobProfile[]>; onEdit: (profile: JobProfile) => void }) {
  const profile = profiles.data?.find((item) => item.id === id);
  if (!profile) {
    return (
      <>
        <PageHeader title="Quién sigue" back={BACK} />
        <Loaded of={profiles}>
          {() => (
            <Empty icon={Milestone} title="Ese puesto ya no existe" action={<Button href={BACK.href}>Ver los puestos</Button>}>
              Puede que lo hayan eliminado.
            </Empty>
          )}
        </Loaded>
      </>
    );
  }
  return <WhoIsNext profile={profile} all={profiles.data ?? []} onEdit={() => onEdit(profile)} />;
}

function WhoIsNext({ profile, all, onEdit }: { profile: JobProfile; all: JobProfile[]; onEdit: () => void }) {
  const me = useMe();
  const before = stepBefore(all, profile.level).map((item) => item.name);
  const first = before.length === 0;
  const people = useApi<ProfileReadiness[]>(`/job-profiles/${profile.id}/people`);
  const asks = first || openCourses(profile).length > 0;
  const nobody = people.data !== undefined && candidates(people.data, profile).length === 0;
  const lead = first
    ? "Gente que todavía no tiene puesto. Al dárselo le llegan sus cursos."
    : `Gente que hoy es ${before.join(" o ")}, de quien ya está listo a quien más le falta.${
        can(me, "ASSIGNMENTS_MANAGE") ? " Escoge a quienes quieras preparar y asígnales lo que les falta." : ""
      }`;
  return (
    <>
      <PageHeader title={first ? `Quién puede ser ${profile.name}` : `Quién sigue para ${profile.name}`} back={BACK} lead={asks && !nobody ? lead : null} />
      {!asks ? (
        <Empty
          icon={BookPlus}
          title={profile.courses.length === 0 ? `${profile.name} todavía no pide cursos` : "Sus cursos todavía no se publican"}
          action={
            <Button icon={Pencil} onClick={onEdit}>
              Escoger sus cursos
            </Button>
          }
        >
          Con ellos se sabe quién está listo para subir.
        </Empty>
      ) : (
        <Loaded
          of={people}
          empty={() =>
            nobody && (
              <Empty icon={Users} title={first ? "Todos ya tienen un puesto" : `Nadie es ${before.join(" ni ")} todavía`} action={<Button href={BACK.href}>Ver los puestos</Button>}>
                {first ? "Aquí sale quien se dé de alta sin puesto." : "Cuando haya gente en el puesto anterior, aquí vas a ver quién puede subir."}
              </Empty>
            )
          }
        >
          {(rows) => (
            <Refreshing on={people.refreshing}>
              <Candidates rows={candidates(rows, profile)} profile={profile} first={first} />
            </Refreshing>
          )}
        </Loaded>
      )}
    </>
  );
}

function Candidates({ rows, profile, first }: { rows: ProfileReadiness[]; profile: JobProfile; first: boolean }) {
  const me = useMe();
  const [query, setQuery] = useQuery({ search: "", page: "1" });
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const { promote, prepare, busy } = usePromotion();
  const [manages, assigns] = [can(me, "PEOPLE_MANAGE"), can(me, "ASSIGNMENTS_MANAGE")];

  const text = normalize(query.search);
  const found = rows.filter((row) => normalize([row.name, row.serviceName].join(" ")).includes(text));
  const page = Math.max(1, Number(query.page) || 1);
  const chosen = rows.filter((row) => picked.has(row.id) && toAssign(row).length > 0);

  const columns: Column<ProfileReadiness>[] = [
    { key: "person", title: "Persona", main: true, cell: (row) => <PersonLine person={row} detail={row.serviceName ?? "Sin servicio"} /> },
    {
      key: "done",
      title: "Cursos del puesto",
      cell: (row) => (
        <Stack gap={2}>
          <span className="nums">
            {row.done} de {row.total}
          </span>
          <StepsMeter done={row.done} total={row.total} label={`Avance de ${row.name}`} tone={isReady(row) ? "ok" : "red"} />
        </Stack>
      )
    },
    { key: "score", title: "Promedio", right: true, cell: (row) => scoreText(row.averageScore) },
    { key: "missing", title: "Le falta", full: true, cell: (row) => (row.missing.length > 0 ? <Missing of={row} /> : null) }
  ];
  return (
    <Stack gap={4}>
      <Filters search={{ value: query.search, onChange: (search) => setQuery({ search }), label: "Buscar por nombre o servicio", placeholder: "Nombre o servicio" }} />
      {found.length === 0 ? (
        <Empty icon={SearchX} title={`Nadie coincide con "${query.search}"`} action={<Button onClick={() => setQuery({ search: "" })}>Borrar búsqueda</Button>} />
      ) : (
        <DataTable
          label={`Quién sigue para ${profile.name}`}
          rows={found.slice((page - 1) * PAGE, page * PAGE)}
          rowKey={(row) => row.id}
          href={(row) => `/gestion/personas/${row.id}`}
          columns={profile.courses.length > 0 ? columns : columns.slice(0, 1)}
          {...(assigns && !first ? { selected: picked, onSelect: setPicked, canSelect: (row: ProfileReadiness) => toAssign(row).length > 0 } : {})}
          {...(manages && (first || found.some(isReady))
            ? {
                actions: (row: ProfileReadiness) =>
                  first || isReady(row) ? (
                    <Button size="sm" icon={first ? UserCheck : TrendingUp} disabled={busy} onClick={() => void promote(row, profile, { first })}>
                      {first ? "Darle el puesto" : "Subir de puesto"}
                    </Button>
                  ) : null
              }
            : {})}
        />
      )}
      <Pager of={{ items: found, total: found.length, page, pageSize: PAGE }} onPage={(next) => setQuery({ page: String(next) })} noun={["persona", "personas"]} />
      <BulkBar count={chosen.length} noun={["persona escogida", "personas escogidas"]} onClear={() => setPicked(new Set())}>
        <Button
          size="sm"
          variant="primary"
          icon={BookPlus}
          busy={busy}
          onClick={async () => {
            const lacking = openCourses(profile).filter((course) => chosen.some((row) => toAssign(row).some((other) => other.id === course.id)));
            if (await prepare(chosen, lacking, profile)) {
              setPicked(new Set());
            }
          }}
        >
          Asignar lo que {chosen.length === 1 ? "le" : "les"} falta
        </Button>
      </BulkBar>
    </Stack>
  );
}

/** Lo que le falta. Lo que ya lleva se dice, para no asignárselo otra vez. */
function Missing({ of: { missing } }: { of: ProfileReadiness }) {
  const [taking, waiting] = [missing.filter((course) => course.assigned), missing.filter((course) => !course.assigned)];
  const titles = (courses: CourseRef[]) => listText(courses.map((course) => course.title));
  return (
    <Stack gap={1}>
      {waiting.length > 0 ? <span>{titles(waiting)}</span> : null}
      {taking.length > 0 ? (
        <Soft small>
          Ya {taking.length === 1 ? "lo" : "los"} lleva: {titles(taking)}
        </Soft>
      ) : null}
    </Stack>
  );
}
