"use client";

/** Quién atiende un refuerzo y para cuándo queda. */
import { useState } from "react";
import type { ReinforcementDetail } from "@/lib/contract";
import { useForm } from "@/lib/form";
import { firstName } from "@/lib/format";
import { useMe } from "@/lib/session";
import { Button, DateTimeField, Dialog, Problem, SelectField, Stack } from "@/ui";
import { change, useReinforcementChange, type Changes } from "./reinforcement-change";

export function AppointmentDialog({ of: item, onClose, onDone, onGone }: Changes & { of: ReinforcementDetail; onClose: () => void }) {
  const me = useMe();
  const [now] = useState(() => new Date().toISOString());
  const form = useForm({ assigneeId: item.assignee?.id ?? "", scheduledFor: item.scheduledFor });
  const save = useReinforcementChange(
    ({ assigneeId, scheduledFor }: Partial<typeof form.values>) =>
      change(item.id, {
        ...(assigneeId === undefined ? {} : { assigneeId: assigneeId || null }),
        ...(scheduledFor === undefined ? {} : { scheduledFor })
      }),
    { inline: true, ok: () => "Guardado", onDone, onGone }
  );
  return (
    <Dialog
      open
      title="Quién lo atiende y cuándo"
      lead={`${item.person.name}, ${item.course.title}`}
      onClose={onClose}
      dirty={form.dirty}
      onSubmit={() => (form.dirty ? void save.run(form.changes) : onClose())}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            Guardar
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        <SelectField
          label="Quién lo atiende"
          empty="Nadie todavía"
          options={item.assignees.map((person) => ({ value: person.id, label: person.id === me.id ? `${person.name} (tú)` : person.name }))}
          {...form.field("assigneeId")}
          error={save.fields.assigneeId}
        />
        <DateTimeField
          label="Día y hora de la cita"
          optional
          min={now}
          hint={`Le avisamos a ${firstName(item.person.name)} cuándo es y con quién.`}
          {...form.field("scheduledFor")}
          error={save.fields.scheduledFor}
        />
        <Problem of={save.problem} />
      </Stack>
    </Dialog>
  );
}
