"use client";

import { api } from "@/lib/api";
import type { ClientDetail, ClientRow } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { useForm } from "@/lib/form";
import { Button, Dialog, Problem, Stack, TextArea, TextField } from "@/ui";

/** Alta y corrección de un cliente. */
export function ClientForm({ client, onClose, onSaved }: { client?: ClientRow; onClose: () => void; onSaved: (client: ClientDetail) => void }) {
  const form = useForm({
    name: client?.name ?? "",
    contactName: client?.contactName ?? "",
    contactPhone: client?.contactPhone ?? "",
    contactEmail: client?.contactEmail ?? "",
    notes: client?.notes ?? ""
  });
  const save = useAction(
    () =>
      client
        ? api.put<ClientDetail>(`/clients/${client.id}`, { name: form.values.name, ...form.changes })
        : api.post<ClientDetail>("/clients", form.values),
    {
      ok: (saved) => (client ? "Datos guardados" : `${saved.name} ya está en tus clientes`),
      inline: true,
      onDone: (saved) => {
        refresh("/clients", "/services");
        onSaved(saved);
      }
    }
  );
  return (
    <Dialog
      open
      title={client ? "Editar cliente" : "Cliente nuevo"}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => void save.run()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            {client ? "Guardar cambios" : "Guardar cliente"}
          </Button>
        </>
      }
    >
      <Stack>
        <TextField
          label="Nombre del cliente"
          hint="Así va a salir en sus reportes."
          maxLength={120}
          autoFocus
          error={save.fields.name}
          {...form.field("name")}
        />
        <TextField
          label="¿Con quién se trata?"
          optional
          maxLength={120}
          autoCapitalize="words"
          error={save.fields.contactName}
          {...form.field("contactName")}
        />
        <TextField
          label="Teléfono"
          hint="Con él se le manda el reporte directo por WhatsApp."
          type="tel"
          inputMode="tel"
          optional
          maxLength={40}
          error={save.fields.contactPhone}
          {...form.field("contactPhone")}
        />
        <TextField label="Correo" type="email" optional maxLength={160} error={save.fields.contactEmail} {...form.field("contactEmail")} />
        <TextArea label="Notas" hint="Solo las ve el personal de TSC." optional rows={3} error={save.fields.notes} {...form.field("notes")} />
        <Problem of={save.problem} />
      </Stack>
    </Dialog>
  );
}
