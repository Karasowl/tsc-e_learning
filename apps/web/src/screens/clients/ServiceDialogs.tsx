"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { PersonRef, ServiceDetail, ServicePerson } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { useForm } from "@/lib/form";
import { Avatar, Button, Choice, Dialog, Problem, SearchPicker, Segments, Stack } from "@/ui";
import { usePositions } from "./AddPeople";
import { SuggestField } from "./pieces";

type Props = { service: ServiceDetail; onClose: () => void; onSaved: (service: ServiceDetail) => void };

/** Quién ve este servicio y a quién le llegan sus refuerzos. */
export function ManagersDialog({ service, onClose, onSaved }: Props) {
  const form = useForm<{ managers: PersonRef[] }>({ managers: service.managers });
  const { managers } = form.values;
  const [role, setRole] = useState<"TEACHER" | "ADMIN">("TEACHER");
  const save = useAction(() => api.put<ServiceDetail>(`/services/${service.id}/managers`, { userIds: managers.map((person) => person.id) }), {
    ok: "Responsables guardados",
    inline: true,
    onDone: (saved) => {
      onSaved(saved);
      onClose();
    }
  });
  return (
    <Dialog
      open
      size="large"
      title={`Responsables de ${service.name}`}
      lead="Ven cómo va la gente de este lugar, le asignan cursos y la refuerzan."
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => void save.run()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            Guardar responsables
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        <Segments
          label="Buscar entre"
          value={role}
          onChange={setRole}
          items={[
            { key: "TEACHER", label: "Instructores" },
            { key: "ADMIN", label: "Administradores" }
          ]}
        />
        <SearchPicker<PersonRef>
          label="¿Quiénes lo llevan?"
          value={managers}
          onChange={(next) => form.set({ managers: next })}
          path="/people/options"
          query={{ role, limit: 60 }}
          placeholder="Buscar por nombre"
          noun={["responsable", "responsables"]}
          name={(person) => person.name}
          detail={(person) => person.jobTitle}
          start={(person) => <Avatar person={person} size={36} />}
          nothing="Nadie con ese nombre."
          error={save.fields.userIds}
        />
        {managers.length > 1 ? (
          <Choice
            label="¿A quién le llegan los refuerzos?"
            hint="Cuando alguien de este servicio reprueba, a esa persona le toca reforzarlo."
            value={managers[0]?.id ?? null}
            onChange={(id) => form.set({ managers: [...managers.filter((person) => person.id === id), ...managers.filter((person) => person.id !== id)] })}
            options={[...managers].sort((a, b) => a.name.localeCompare(b.name, "es")).map((person) => ({ value: person.id, label: person.name }))}
          />
        ) : null}
        <Problem of={save.problem} />
      </Stack>
    </Dialog>
  );
}

/** De qué trabaja alguien en este lugar. */
export function PositionDialog({ service, person, onClose, onSaved }: Props & { person: ServicePerson }) {
  const positions = usePositions(service);
  const form = useForm({ position: person.position ?? "" });
  const save = useAction(() => api.put<ServiceDetail>(`/services/${service.id}/people/${person.id}`, form.values), {
    ok: "Puesto guardado",
    inline: true,
    onDone: (saved) => {
      onSaved(saved);
      onClose();
    }
  });
  const depends = service.courses.some((course) => course.positions.length > 0);
  return (
    <Dialog
      open
      title={`Puesto de ${person.name}`}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => void save.run()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            Guardar puesto
          </Button>
        </>
      }
    >
      <Stack>
        <SuggestField
          label={`Puesto en ${service.name}`}
          hint={
            depends
              ? "Aquí hay cursos que solo se piden a ciertos puestos. Al cambiarlo se le asignan los que le tocan y los que ya no quedan en pausa."
              : "Si lo dejas vacío, cuenta el puesto de su expediente."
          }
          options={positions}
          maxLength={80}
          error={save.fields.position}
          {...form.field("position")}
        />
        <Problem of={save.problem} />
      </Stack>
    </Dialog>
  );
}
