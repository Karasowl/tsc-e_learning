"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { JobProfile, PersonOption, ServiceDetail, ServiceRow } from "@/lib/contract";
import { useAction, useApi } from "@/lib/data";
import { useForm } from "@/lib/form";
import { listText, plural } from "@/lib/format";
import { isAdmin, useMe } from "@/lib/session";
import { Avatar, Button, Callout, Choice, Dialog, Problem, SearchPicker, Stack } from "@/ui";
import { SuggestField, unique } from "./pieces";
import { appliesTo } from "./words";

type Where = "move" | "both";

/** Los puestos que ya se usan aquí y los del catálogo, para no escribir el mismo de dos maneras. */
export function usePositions(service: ServiceDetail): string[] {
  const { data = [] } = useApi<JobProfile[]>("/job-profiles");
  return unique([
    ...service.courses.flatMap((course) => course.positions),
    ...service.peopleList.map((person) => person.position),
    ...data.filter((job) => job.active).map((job) => job.name)
  ]);
}

/** Meter gente a un servicio. Si alguien ya trabaja en otro, hay que decir si se cambia o si queda en los dos. */
export function AddPeople({
  service,
  person,
  onClose,
  onSaved
}: {
  service: ServiceDetail;
  /** Ya escogida, cuando se viene de buscar quién cubre. */
  person?: PersonOption | undefined;
  onClose: () => void;
  onSaved: (service: ServiceDetail) => void;
}) {
  const form = useForm<{ people: PersonOption[]; position: string; where: Where | null }>({
    people: person ? [person] : [],
    position: "",
    where: null
  });
  const { people, position, where } = form.values;
  const [checked, setChecked] = useState(false);
  const positions = usePositions(service);
  const here = new Set(service.peopleList.map((member) => member.id));
  const busyElsewhere = people.filter((member) => member.serviceName);
  // Solo la administración saca a alguien de un servicio que lleva otra persona. Los demás ven aquí nada más los suyos.
  const own = useApi<ServiceRow[]>(isAdmin(useMe()) ? null : "/services").data;
  const foreign = own ? busyElsewhere.filter((member) => !own.some((mine) => mine.name === member.serviceName)) : [];
  const asks = busyElsewhere.length > 0 && foreign.length === 0;

  const save = useAction(
    () =>
      api.post<{ service: ServiceDetail; assigned: number }>(`/services/${service.id}/people`, {
        userIds: people.map((member) => member.id),
        ...(position.trim() ? { position } : {}),
        move: asks && where === "move"
      }),
    {
      ok: ({ assigned }) =>
        [
          people.length === 1 ? `${people[0]?.name} ya trabaja en ${service.name}.` : `${people.length} personas ya trabajan en ${service.name}.`,
          assigned > 0 ? `Se ${assigned === 1 ? "asignó" : "asignaron"} ${plural(assigned, "curso", "cursos")}.` : ""
        ]
          .filter(Boolean)
          .join(" "),
      inline: true,
      onDone: (done) => {
        onSaved(done.service);
        onClose();
      }
    }
  );

  const courses = service.courses.filter(
    ({ course, positions: only }) =>
      course.status === "PUBLISHED" && (people.length === 0 || people.some((member) => appliesTo(only, position || member.jobTitle)))
  );
  const them = people.length === 1 ? "le" : "les";
  const problems = {
    people: checked && people.length === 0 ? "Escoge a quién vas a agregar." : undefined,
    where: checked && asks && !where ? "Escoge qué va a pasar con su otro servicio." : undefined
  };
  const places = unique(busyElsewhere.map((member) => member.serviceName));
  const one = busyElsewhere.length === 1 ? busyElsewhere[0] : undefined;
  return (
    <Dialog
      open
      size={person ? "medium" : "large"}
      title={person ? `Agregar a ${person.name} a ${service.name}` : `Agregar personas a ${service.name}`}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => {
        setChecked(true);
        if (people.length > 0 && (!asks || where)) {
          void save.run();
        }
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            {people.length > 1 ? `Agregar a ${people.length} personas` : "Agregar al servicio"}
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        {person ? null : (
          <SearchPicker<PersonOption>
            label="¿A quién?"
            error={problems.people ?? save.fields.userIds}
            value={people}
            onChange={(next) => form.set({ people: next })}
            path="/people/options"
            query={{ limit: 60 }}
            placeholder="Nombre o número"
            noun={["persona", "personas"]}
            name={(member) => member.name}
            detail={(member) => [member.employeeCode, member.serviceName ? `Hoy en ${member.serviceName}` : "Sin servicio"].filter(Boolean).join(" · ")}
            start={(member) => <Avatar person={member} size={36} />}
            blocked={(member) => (here.has(member.id) ? "Ya trabaja aquí" : null)}
            nothing="Nadie con ese nombre."
          />
        )}
        {asks ? (
          <Choice<Where>
            label={
              one
                ? `${one.name} hoy trabaja en ${one.serviceName}. ¿Qué va a pasar?`
                : `${busyElsewhere.length} de estas personas ya trabajan en otro servicio. ¿Qué va a pasar?`
            }
            error={problems.where}
            value={where}
            onChange={(next) => form.set({ where: next })}
            options={[
              {
                value: "move",
                label: one ? `Se cambia a ${service.name}` : `Se cambian a ${service.name}`,
                hint: one
                  ? `Sale de ${one.serviceName} y de cualquier otro servicio. Lo que le falte de allá queda en pausa, y lo que ya acreditó se conserva.`
                  : `Salen de ${listText(places)} y de cualquier otro servicio. Lo que les falte de allá queda en pausa, y lo que ya acreditaron se conserva.`
              },
              {
                value: "both",
                label: one ? "Trabaja en los dos" : "Trabajan en los dos",
                hint: one
                  ? "Se queda donde está y también cubre aquí. Se le piden los cursos de los dos lugares."
                  : "Se quedan donde están y también cubren aquí. Se les piden los cursos de los dos lugares."
              }
            ]}
          />
        ) : null}
        {foreign.length > 0 ? (
          <Callout>
            {people.length === 1
              ? `${foreign[0]?.name} se queda también en ${foreign[0]?.serviceName}, porque ese servicio lo lleva otra persona. `
              : `${listText(foreign.map((member) => member.name))} ${
                  foreign.length === 1 ? "trabaja en un servicio" : "trabajan en servicios"
                } que lleva otra persona. Al agregarlos juntos, nadie sale de donde está. `}
            Si alguien se tiene que cambiar, pídeselo a la administración.
          </Callout>
        ) : null}
        <SuggestField
          label={people.length > 1 ? "Puesto de todos aquí" : "Puesto aquí"}
          hint="Hay cursos que solo se piden a ciertos puestos. Si lo dejas vacío, cuenta el puesto de su expediente."
          options={positions}
          maxLength={80}
          value={position}
          onChange={(next) => form.set({ position: next })}
          error={save.fields.position}
        />
        <Callout>
          {courses.length === 0
            ? service.courses.length === 0
              ? `Este servicio todavía no pide ningún curso, así que no se ${them} asigna nada.`
              : "Ninguno de los cursos de este servicio se le pide a ese puesto."
            : `Al entrar se ${them} ${courses.length === 1 ? "asigna" : "asignan"} con su plazo: ${listText(
                courses.map(({ course }) => course.title),
                6
              )}. Lo que ya ${people.length === 1 ? "tenga" : "tengan"} acreditado no se repite.`}
        </Callout>
        <Problem of={save.problem} />
      </Stack>
    </Dialog>
  );
}
