"use client";

import { api } from "@/lib/api";
import type { ClientRow, ServiceDetail, ServiceRow } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { useForm } from "@/lib/form";
import { Button, Dialog, Problem, SelectField, Stack, TextArea, TextField } from "@/ui";
import { SuggestField, unique } from "./pieces";

/** Alta y corrección de un servicio. Con `clientId` ya viene escogido de qué cliente es. */
export function ServiceForm({
  service,
  clientId = "",
  onClose,
  onSaved
}: {
  service?: ServiceRow;
  clientId?: string;
  onClose: () => void;
  onSaved: (service: ServiceDetail) => void;
}) {
  const clients = useApi<ClientRow[]>("/clients", { status: "ACTIVE" });
  const others = useApi<ServiceRow[]>("/services");
  const form = useForm({
    name: service?.name ?? "",
    clientId: service?.client?.id ?? clientId,
    address: service?.address ?? "",
    city: service?.city ?? "",
    serviceLine: service?.serviceLine ?? "",
    notes: service?.notes ?? ""
  });
  const save = useAction(
    () =>
      service
        ? api.put<ServiceDetail>(`/services/${service.id}`, { name: form.values.name, ...form.changes })
        : api.post<ServiceDetail>("/services", form.values),
    {
      ok: (saved) => (service ? "Datos guardados" : `${saved.name} ya está en tus servicios`),
      inline: true,
      onDone: (saved) => {
        refresh("/services", "/clients");
        onSaved(saved);
      }
    }
  );

  // El cliente de un servicio archivado no está en la lista de activos, y aun así se tiene que leer.
  const own = service?.client;
  const options = (clients.data ?? []).map(({ id, name }) => ({ value: id, label: name }));
  if (own && !options.some((option) => option.value === own.id)) {
    options.unshift({ value: own.id, label: own.name });
  }
  return (
    <Dialog
      open
      title={service ? "Editar servicio" : "Servicio nuevo"}
      lead={service ? undefined : "Un servicio es el lugar donde trabaja tu gente: una planta, una plaza, una caseta."}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => void save.run()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            {service ? "Guardar cambios" : "Guardar servicio"}
          </Button>
        </>
      }
    >
      <Stack>
        <TextField
          label="Nombre del servicio"
          placeholder="Planta Norte, caseta 2"
          maxLength={120}
          autoFocus
          error={save.fields.name}
          {...form.field("name")}
        />
        <SelectField
          label="Cliente"
          hint={clients.problem ? "No se pudieron cargar los clientes. Puedes guardarlo así y escogerlo después." : undefined}
          empty={clients.loading ? "Cargando clientes…" : "Sin cliente por ahora"}
          optional
          options={options}
          error={save.fields.clientId}
          {...form.field("clientId")}
        />
        <TextField label="Dirección" optional maxLength={240} error={save.fields.address} {...form.field("address")} />
        <TextField label="Ciudad o municipio" optional maxLength={80} autoCapitalize="words" error={save.fields.city} {...form.field("city")} />
        <SuggestField
          label="Tipo de servicio"
          options={unique((others.data ?? []).map((other) => other.serviceLine))}
          maxLength={80}
          error={save.fields.serviceLine}
          {...form.field("serviceLine")}
        />
        <TextArea label="Notas" hint="Solo las ve el personal de TSC." optional rows={3} error={save.fields.notes} {...form.field("notes")} />
        <Problem of={save.problem} />
      </Stack>
    </Dialog>
  );
}
