"use client";

/** Cambiar a alguien de servicio, viendo antes qué cursos le llegan y cuáles quedan en pausa. */
import { api } from "@/lib/api";
import type { PersonFile, ServiceRow } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { useForm } from "@/lib/form";
import { Button, Dialog, Problem, SelectField, Stack } from "@/ui";
import { MovePreviewNote } from "./MovePreview";
import { PositionField } from "./PositionField";

export function MoveDialog({ person, onClose }: { person: PersonFile["person"]; onClose: () => void }) {
  const services = useApi<ServiceRow[]>("/services", { status: "ACTIVE" });
  const form = useForm({ serviceId: person.service?.id ?? "", position: person.service?.position ?? "" });
  const { serviceId, position } = form.values;
  const moved = "serviceId" in form.changes;
  const target = services.data?.find((service) => service.id === serviceId);

  const save = useAction(() => api.put<PersonFile>(`/people/${person.id}`, { name: person.name, serviceId, position }), {
    inline: true,
    ok: !moved ? "Puesto guardado." : target ? `${person.name} ya está en ${target.name}.` : `${person.name} ya no tiene servicio.`,
    onDone: () => {
      refresh("/people", "/services", "/assignments", "/dashboard");
      onClose();
    }
  });

  return (
    <Dialog
      open
      title={person.service ? `Cambiar de servicio a ${person.name}` : `Servicio de ${person.name}`}
      {...(person.service ? { lead: `Hoy está en ${person.service.name}. Al cambiarlo, esa etapa queda guardada en su historia.` } : {})}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => void save.run()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy} disabled={!form.dirty}>
            {!moved ? "Guardar puesto" : serviceId ? "Cambiar de servicio" : "Quitar del servicio"}
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        <SelectField
          label="¿A cuál servicio?"
          empty="Sin servicio"
          value={serviceId}
          // El puesto es de cada servicio: el de antes no pasa al nuevo.
          onChange={(next) => form.set({ serviceId: next, position: next === person.service?.id ? (person.service.position ?? "") : "" })}
          options={(services.data ?? []).map((service) => ({
            value: service.id,
            label: service.client ? `${service.name}, ${service.client.name}` : service.name
          }))}
          error={save.fields.serviceId}
        />
        {serviceId ? (
          <PositionField serviceId={serviceId} usual={person.jobProfile?.name ?? null} error={save.fields.position} {...form.field("position")} />
        ) : null}
        {form.dirty ? <MovePreviewNote personId={person.id} change={{ serviceId, position }} disabled={person.status === "DISABLED"} /> : null}
        {Object.keys(save.fields).length > 0 ? null : <Problem of={save.problem} />}
      </Stack>
    </Dialog>
  );
}
