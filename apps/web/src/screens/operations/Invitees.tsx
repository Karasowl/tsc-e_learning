"use client";

/** A quién se invita: la gente del servicio lista para escogerse y, si hace falta, alguien más. */
import { useState } from "react";
import { UserCheck, UserPlus } from "lucide-react";
import type { AssignmentRow, AssignmentsPage, CourseRef, PersonOption, ServiceDetail } from "@/lib/contract";
import { useApi, type Loadable } from "@/lib/data";
import { Avatar, Bones, Button, PeoplePicker, Problem, SearchPicker, Soft, Stack, TRAINING } from "@/ui";
import { asOption } from "./session-draft";

/** Le sirve ir: no ha tomado esta capacitación, o ya se le venció el curso. */
const needsIt = (row: AssignmentRow | undefined) =>
  !row || row.status === "EXPIRED" || (row.trainedAt === null && row.status !== "COMPLETED" && row.status !== "SUSPENDED");

const stateText = (row: AssignmentRow | undefined) =>
  !row ? "No tiene el curso" : row.trainedAt && row.status !== "COMPLETED" && row.status !== "EXPIRED" ? "Ya tomó la capacitación" : TRAINING[row.status].label;

export type ServicePeople = {
  service: Loadable<ServiceDetail>;
  people: PersonOption[];
  /** Cómo va cada quien con el curso. Null: no hay curso, o todavía no se sabe. */
  rows: Map<string, AssignmentRow> | null;
};

/** La gente que trabaja en el servicio y cómo va con ese curso. */
export function useServicePeople(serviceId: string, courseId: string | undefined): ServicePeople {
  const service = useApi<ServiceDetail>(serviceId ? `/services/${serviceId}` : null);
  const path = serviceId && courseId ? "/assignments" : null;
  const query = { courseId, serviceId, pageSize: 200 };
  const first = useApi<AssignmentsPage>(path, query);
  const more = (first.data?.total ?? 0) > 200;
  const second = useApi<AssignmentsPage>(more ? path : null, { ...query, page: 2 });
  const { data } = service;
  return {
    service,
    people: (data?.peopleList ?? []).map((person) => ({ ...asOption(person), serviceName: data?.name ?? null })),
    rows: first.data && (!more || second.data) ? new Map([...first.data.items, ...(second.data?.items ?? [])].map((row) => [row.person.id, row])) : null
  };
}

export function Invitees({
  value,
  onChange,
  course,
  instructor,
  here,
  locked,
  error
}: {
  value: PersonOption[];
  onChange: (people: PersonOption[]) => void;
  course: CourseRef | null;
  /** Quien la da no va en la lista. */
  instructor: PersonOption | null;
  here: ServicePeople;
  /** Ya se les pasó lista: no se pueden quitar. */
  locked: ReadonlySet<string>;
  error?: string | undefined;
}) {
  const [more, setMore] = useState(false);
  const { service, people, rows } = here;
  const isHere = new Set(people.map((person) => person.id));
  const mine = value.filter((person) => isHere.has(person.id));
  const others = value.filter((person) => !isHere.has(person.id));
  /** Quien ya tiene asistencia se queda, aunque se toque "Quitar todos". */
  const keep = (before: PersonOption[], next: PersonOption[]) => [...before.filter((person) => locked.has(person.id) && !next.includes(person)), ...next];
  const setMine = (next: PersonOption[]) => onChange([...others, ...keep(mine, next)]);
  const setOthers = (next: PersonOption[]) => onChange([...mine, ...keep(others, next)]);

  const lacking = rows ? people.filter((person) => person.id !== instructor?.id && needsIt(rows.get(person.id))) : [];
  const allIn = lacking.length > 0 && lacking.length === mine.length && lacking.every((person) => mine.some((item) => item.id === person.id));
  // Un servicio que ya no le toca a quien edita: su gente se ve como la demás.
  const gone = service.problem?.status === 404;
  const listed = people.length > 0;
  const taken = (person: PersonOption) => (person.id === instructor?.id ? "Es quien la da" : locked.has(person.id) ? "Ya se le pasó lista" : null);

  return (
    <Stack gap={5}>
      {service.loading ? <Bones rows={4} height={54} /> : null}
      {service.problem && !service.data && !gone ? (
        <Problem
          of={service.problem}
          action={
            <Button size="sm" busy={service.refreshing} onClick={() => void service.reload()}>
              Reintentar
            </Button>
          }
        />
      ) : null}
      {service.data && !listed ? <Soft>En {service.data.name} no trabaja nadie todavía. Busca a quién invitar aquí abajo.</Soft> : null}
      {listed ? (
        <Stack gap={3}>
          {course && rows ? (
            lacking.length === 0 ? (
              <Soft>A nadie de este servicio le falta el curso.</Soft>
            ) : (
              <Button icon={UserCheck} disabled={allIn} onClick={() => setMine(lacking)}>
                {allIn
                  ? "Ya están quienes lo necesitan"
                  : lacking.length === 1
                    ? "Escoger a quien le falta el curso"
                    : `Escoger a los ${lacking.length} que les falta el curso`}
              </Button>
            )
          ) : null}
          <SearchPicker<PersonOption>
            label={`Gente de ${service.data?.name ?? "este servicio"}`}
            optional
            placeholder="Buscar por nombre"
            rows={people}
            value={mine}
            onChange={setMine}
            name={(person) => person.name}
            detail={(person) => [person.employeeCode, rows ? stateText(rows.get(person.id)) : person.jobTitle].filter(Boolean).join(" · ")}
            start={(person) => <Avatar person={person} size={36} />}
            blocked={taken}
            nothing="Nadie con ese nombre en este servicio. Búscalo abajo."
            noun={["persona", "personas"]}
          />
        </Stack>
      ) : null}
      {listed && !more && others.length === 0 ? (
        <Button variant="quiet" icon={UserPlus} onClick={() => setMore(true)}>
          Invitar a alguien de otro servicio
        </Button>
      ) : service.loading ? null : (
        <PeoplePicker
          label={listed ? "De otro servicio" : "Invitados"}
          optional
          {...(listed || service.data ? {} : { hint: "Escoge el servicio y aquí sale su gente. También puedes buscar por nombre." })}
          value={others}
          onChange={setOthers}
          blocked={(person) => taken(person) ?? (isHere.has(person.id) ? "Está en la lista de arriba" : null)}
          error={error}
        />
      )}
    </Stack>
  );
}
