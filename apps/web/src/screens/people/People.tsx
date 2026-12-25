"use client";

/** Colaboradores: encontrar a alguien, ver cómo va y dar de alta. */
import { useState, type ReactNode } from "react";
import { BookPlus, FileSpreadsheet, KeyRound, SearchX, UserPlus, Users } from "lucide-react";
import type { JobProfile, Page as PageOf, PersonRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { phoneText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useQuery } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { useAccessLink } from "@/parts/access";
import { AssignDialog } from "@/parts/assignments";
import { ServiceFilter } from "@/parts/filters";
import {
  BulkBar,
  Button,
  type Column,
  ComplianceMeter,
  DataTable,
  Empty,
  Filters,
  Loaded,
  Page,
  PageHeader,
  Pager,
  PersonLine,
  Pill,
  Refreshing,
  ROLE_LABEL,
  Row,
  SelectField,
  Soft,
  Stack,
  toast,
  UserPill
} from "@/ui";
import { useNewLinks } from "./AccessLinks";
import { PersonForm } from "./PersonForm";

const NO_FILTERS = { serviceId: "", jobProfileId: "", status: "", training: "" };

export default function People() {
  const me = useMe();
  const [query, setQuery] = useQuery({ search: "", ...NO_FILTERS, page: "1" });
  const people = useApi<PageOf<PersonRow>>("/people", query, { keep: true });
  const access = useAccessLink();
  const [creating, setCreating] = useState(false);
  const manages = can(me, "PEOPLE_MANAGE");
  const roomy = useMedia("(min-width: 768px)");

  const filters = [query.serviceId, query.jobProfileId, query.status, query.training].filter(Boolean).length;
  const clear = () => setQuery({ ...NO_FILTERS, search: "" });
  return (
    <Page width="wide">
      <PageHeader
        title="Colaboradores"
        actions={
          manages ? (
            <>
              <Button icon={FileSpreadsheet} href="/gestion/personas/importar">
                Alta de varias
              </Button>
              <Button variant="primary" icon={UserPlus} onClick={() => setCreating(true)}>
                Dar de alta
              </Button>
            </>
          ) : null
        }
      />
      <Filters
        search={{
          value: query.search,
          onChange: (search) => setQuery({ search }),
          label: "Buscar por nombre, número de empleado, celular o correo",
          placeholder: roomy ? "Nombre, número o celular" : "Buscar persona"
        }}
        active={filters}
        onClear={() => setQuery(NO_FILTERS)}
      >
        <ServiceFilter value={query.serviceId} onChange={(serviceId) => setQuery({ serviceId })} />
        <JobFilter value={query.jobProfileId} onChange={(jobProfileId) => setQuery({ jobProfileId })} />
        <SelectField
          hideLabel
          label="Cómo van"
          empty="Cualquier avance"
          value={query.training}
          onChange={(training) => setQuery({ training })}
          options={[
            { value: "OVERDUE", label: "Fuera de plazo" },
            { value: "REINFORCEMENT", label: "Por reforzar" },
            { value: "READY", label: "Con todo acreditado" },
            { value: "NONE", label: "Sin cursos" }
          ]}
        />
        <SelectField
          hideLabel
          label="Cuenta"
          empty="Cualquier cuenta"
          value={query.status}
          onChange={(status) => setQuery({ status })}
          options={[
            { value: "ACTIVE", label: "Cuenta activa" },
            { value: "INVITED", label: "Falta que active" },
            { value: "DISABLED", label: "Suspendida" }
          ]}
        />
      </Filters>
      <Loaded
        of={people}
        empty={(page) =>
          page.total === 0 && <NoPeople search={query.search} filtered={filters > 0} manages={manages} onClear={clear} onCreate={() => setCreating(true)} />
        }
      >
        {(page) => (
          <Refreshing on={people.refreshing}>
            <PeopleTable page={page} onPage={(next) => setQuery({ page: String(next) })} />
          </Refreshing>
        )}
      </Loaded>
      {creating ? (
        <PersonForm
          searched={people.data?.total === 0 ? query.search : ""}
          onClose={() => setCreating(false)}
          onCreated={({ person, access: link, assigned }) => {
            toast.ok(assigned > 0 ? `${person.name} ya está de alta, con ${plural(assigned, "curso", "cursos")}.` : `${person.name} ya está de alta.`);
            access.show(link, person.name);
          }}
        />
      ) : null}
      {access.dialog}
    </Page>
  );
}

function JobFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { data = [] } = useApi<JobProfile[]>("/job-profiles");
  return (
    <SelectField hideLabel label="Puesto" empty="Todos los puestos" value={value} onChange={onChange} options={data.map((item) => ({ value: item.id, label: item.name }))} />
  );
}

function NoPeople({
  search,
  filtered,
  manages,
  onClear,
  onCreate
}: {
  search: string;
  filtered: boolean;
  manages: boolean;
  onClear: () => void;
  onCreate: () => void;
}) {
  if (search || filtered) {
    return (
      <Empty
        icon={SearchX}
        title={search ? `Nadie coincide con "${search}"` : "Nadie coincide con esos filtros"}
        action={
          <Row>
            <Button onClick={onClear}>{search && !filtered ? "Borrar búsqueda" : "Quitar filtros"}</Button>
            {manages && search ? (
              <Button icon={UserPlus} onClick={onCreate}>
                Dar de alta
              </Button>
            ) : null}
          </Row>
        }
      >
        {search ? "Revisa cómo está escrito, o prueba con su número de empleado o su celular." : "Quita alguno para ver a más personas."}
      </Empty>
    );
  }
  return (
    <Empty
      icon={Users}
      title={manages ? "Todavía no hay nadie dado de alta" : "Todavía no tienes gente a tu cargo"}
      action={
        manages ? (
          <Button icon={UserPlus} onClick={onCreate}>
            Dar de alta a la primera persona
          </Button>
        ) : null
      }
    >
      {manages
        ? "Aquí vas a ver a cada persona, su servicio y cómo va con sus cursos."
        : "Aquí van a salir las personas de tus servicios y las que toman tus cursos."}
    </Empty>
  );
}

/** Número y celular, o qué papel tiene si es del personal. */
function whoText(person: PersonRow, meId: string): string {
  const staff = person.roles.filter((role) => role !== "STUDENT").map((role) => ROLE_LABEL[role]);
  return [person.id === meId ? "Tú" : "", person.employeeCode, phoneText(person.phone) || person.email, ...staff].filter(Boolean).join(" · ");
}

function PeopleTable({ page, onPage }: { page: PageOf<PersonRow>; onPage: (page: number) => void }) {
  const me = useMe();
  // Se guarda el renglón completo: así se puede escoger a alguien, buscar a otro y escogerlo también.
  const [picked, setPicked] = useState<ReadonlyMap<string, PersonRow>>(new Map());
  const [assigning, setAssigning] = useState(false);
  const newLinks = useNewLinks();
  const assigns = can(me, "ASSIGNMENTS_MANAGE");
  const manages = can(me, "PEOPLE_MANAGE");
  const clear = () => setPicked(new Map());

  const chosen = [...picked.values()];
  const waiting = chosen.filter((person) => person.status === "INVITED");
  const columns: Column<PersonRow>[] = [
    { key: "person", title: "Persona", main: true, cell: (row) => <PersonLine person={row} detail={whoText(row, me.id)} /> },
    { key: "service", title: "Servicio y puesto", bare: true, cell: (row) => <Workplace of={row} /> },
    { key: "status", title: "Cuenta", bare: true, cell: (row) => <UserPill of={row.status} /> },
    { key: "training", title: "Cómo va", bare: true, full: true, cell: (row) => <Progress of={row} /> }
  ];
  return (
    <Stack gap={4}>
      <DataTable
        label="Colaboradores"
        rows={page.items}
        rowKey={(row) => row.id}
        href={(row) => `/gestion/personas/${row.id}`}
        columns={columns}
        {...(assigns || manages
          ? {
              selected: new Set(picked.keys()),
              canSelect: (row: PersonRow) => row.status !== "DISABLED",
              onSelect: (next: Set<string>) =>
                setPicked(new Map([...chosen, ...page.items].filter((row) => next.has(row.id)).map((row) => [row.id, row])))
            }
          : {})}
      />
      <Pager of={page} onPage={onPage} noun={["persona", "personas"]} />
      <BulkBar count={picked.size} noun={["persona escogida", "personas escogidas"]} onClear={clear}>
        {assigns ? (
          <Button size="sm" icon={BookPlus} onClick={() => setAssigning(true)}>
            Asignar cursos
          </Button>
        ) : null}
        {manages && waiting.length > 0 ? (
          <Button
            size="sm"
            icon={KeyRound}
            busy={newLinks.progress !== null}
            onClick={() =>
              void newLinks.open(waiting.map((person) => ({ id: person.id, name: person.name, detail: phoneText(person.phone) || person.employeeCode })))
            }
          >
            {newLinks.progress ? `${newLinks.progress.done} de ${newLinks.progress.total}` : `Enlaces de acceso (${waiting.length})`}
          </Button>
        ) : null}
      </BulkBar>
      {assigning ? <AssignDialog people={chosen} onClose={() => setAssigning(false)} onDone={clear} /> : null}
      {newLinks.dialog}
    </Stack>
  );
}

function Workplace({ of: person }: { of: PersonRow }): ReactNode {
  const position = person.service?.position ?? person.jobTitle;
  return (
    <Stack gap={0}>
      <span>{person.service?.name ?? <Soft>Sin servicio</Soft>}</span>
      {position ? <Soft small>{position}</Soft> : null}
    </Stack>
  );
}

function Progress({ of: { roles, status, training } }: { of: PersonRow }) {
  if (training.assigned === 0 && !roles.includes("STUDENT")) {
    return <Soft>No lleva cursos</Soft>;
  }
  return (
    <Stack gap={2}>
      {/* A quien no ha entrado le falta activar su cuenta, no un plan. */}
      <ComplianceMeter compact of={training} hidePill={status === "INVITED"} />
      {training.overdue + training.reinforcement > 0 ? (
        <Row gap={2}>
          {training.overdue > 0 ? <Pill tone="bad">{training.overdue} fuera de plazo</Pill> : null}
          {training.reinforcement > 0 ? <Pill tone="warn">{training.reinforcement} por reforzar</Pill> : null}
        </Row>
      ) : null}
    </Stack>
  );
}
