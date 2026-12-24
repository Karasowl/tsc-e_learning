"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { JobProfile, PersonOption, ServiceDetail } from "@/lib/contract";
import { useAction, useApi } from "@/lib/data";
import { useForm } from "@/lib/form";
import { listText, normalize, plural } from "@/lib/format";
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
  const form = useForm<{ people: PersonOption[]; position: string; where: Where | null }>({ people: person ? [person] : [], position: "", where: null });
  const { people, position, where } = form.values;
  const [checked, setChecked] = useState(false);
  const positions = usePositions(service);
  const here = new Set(service.peopleList.map((member) => member.id));
  const busyElsewhere = people.filter((member) => member.serviceName);
  const asks = busyElsewhere.length > 0;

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
    ({ course, positions: only }) => course.status === "PUBLISHED" && (people.length === 0 || people.some((member) => appliesTo(only, position || member.jobTitle)))
  );
  const problems = {
    people: checked && people.length === 0 ? "Escoge a quién vas a agregar." : undefined,
    where: checked && asks && !where ? "Escoge qué va a pasar con su otro servicio." : undefined
  };
  const places = unique(busyElsewhere.map((member) => member.serviceName));
  const one = busyElsewhere.length === 1 ? busyElsewhere[0] : undefined;
  return (
    <Dialog
      open
      size="large"
      title={`Agregar personas a ${service.name}`}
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
        <SearchPicker<PersonOption>
          label="¿A quién?"
          error={problems.people ?? save.fields.userIds}
          value={people}
          onChange={(next) => form.set({ people: next })}
          path="/people/options"
          query={{ limit: 60 }}
          placeholder="Buscar por nombre o número de empleado"
          noun={["persona", "personas"]}
          name={(member) => member.name}
          detail={(member) => [member.employeeCode, member.serviceName ? `Hoy en ${member.serviceName}` : "Sin servicio"].filter(Boolean).join(" · ")}
          start={(member) => <Avatar person={member} size={36} />}
          blocked={(member) => (here.has(member.id) ? "Ya trabaja aquí" : null)}
          nothing="Nadie con ese nombre."
        />
        {asks ? (
          <Choice<Where>
            label={
              one ? `${one.name} hoy trabaja en ${one.serviceName}. ¿Qué va a pasar?` : `${busyElsewhere.length} de estas personas ya trabajan en otro servicio. ¿Qué va a pasar?`
            }
            error={problems.where}
            value={where}
            onChange={(next) => form.set({ where: next })}
            options={[
              {
                value: "move",
                label: one ? `Se cambia a ${service.name}` : `Se cambian a ${service.name}`,
                hint: `${one ? "Sale" : "Salen"} de ${listText(places)} y de cualquier otro servicio. Lo que ${one ? "le" : "les"} falte de allá queda en pausa, y lo que ya ${one ? "acreditó" : "acreditaron"} se conserva.`
              },
              {
                value: "both",
                label: one ? "Trabaja en los dos" : "Trabajan en los dos",
                hint: `${one ? "Se queda" : "Se quedan"} donde ${one ? "está" : "están"} y también ${one ? "cubre" : "cubren"} aquí. Se ${one ? "le" : "les"} piden los cursos de los dos lugares.`
              }
            ]}
          />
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
              ? "Este servicio todavía no pide ningún curso, así que no se les asigna nada."
              : "Ninguno de los cursos de este servicio se le pide a ese puesto."
            : `Al agregarlos se les ${courses.length === 1 ? "asigna" : "asignan"} con su plazo: ${listText(
                courses.map(({ course }) => course.title),
                6
              )}. Lo que ya tengan acreditado no se repite.`}
        </Callout>
        <Problem of={save.problem && Object.keys(save.fields).length === 0 ? save.problem : null} />
      </Stack>
    </Dialog>
  );
}
