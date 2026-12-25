"use client";

import { useState } from "react";
import { Ellipsis, Handshake, Mail, MessageCircle } from "lucide-react";
import { api } from "@/lib/api";
import type { ClientReportDetail, IsoDate } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { useForm } from "@/lib/form";
import { Button, Choice, DateField, Dialog, Problem, Stack, TextField, type ChoiceOption } from "@/ui";

const OTHER = "otra";
const WAYS: Array<ChoiceOption> = [
  { value: "WhatsApp", label: "WhatsApp", icon: MessageCircle },
  { value: "Correo", label: "Correo", icon: Mail },
  { value: "En persona", label: "En persona", icon: Handshake },
  { value: OTHER, label: "De otra forma", icon: Ellipsis }
];

/** Anota qué día y por dónde se le mandó un reporte al cliente, o corrige lo que ya se había anotado. */
export function SentDialog({
  report,
  via,
  onClose,
  onSaved
}: {
  report: ClientReportDetail;
  /** Por dónde se acaba de mandar, si ya se sabe. */
  via?: string | undefined;
  onClose: () => void;
  onSaved: (report: ClientReportDetail) => void;
}) {
  const now = new Date().toISOString();
  const before = report.sentVia ?? via ?? null;
  const listed = before === null || WAYS.some((way) => way.value === before);
  const form = useForm<{ way: string | null; other: string; on: IsoDate | null }>({
    way: listed ? before : OTHER,
    other: listed ? "" : before,
    on: report.sentAt ?? now
  });
  const { way, other, on } = form.values;
  const how = way === OTHER ? other.trim() : way;
  const [checked, setChecked] = useState(false);
  const save = useAction((body: { via: string; on: IsoDate }) => api.put<ClientReportDetail>(`/client-reports/${report.id}/sent`, body), {
    ok: report.sentAt ? "Quedó corregido" : "Quedó anotado que ya se mandó",
    inline: true,
    onDone: (saved) => {
      onSaved(saved);
      refresh("/client-reports", "/clients");
      onClose();
    }
  });
  return (
    <Dialog
      open
      title={report.sentAt ? "Corregir cuándo y por dónde se mandó" : "¿Ya se lo mandaste al cliente?"}
      lead={report.sentAt ? null : "Anótalo para que todos sepan que ya lo tiene."}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => {
        setChecked(true);
        if (how && on) {
          void save.run({ via: how, on });
        }
      }}
      footer={
        <>
          <Button onClick={onClose}>{report.sentAt ? "Cancelar" : "Todavía no"}</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            {report.sentAt ? "Guardar cambios" : "Marcar como mandado"}
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        <Choice
          label="¿Por dónde?"
          columns={2}
          value={way}
          options={WAYS}
          onChange={(next) => form.set({ way: next })}
          error={checked && !way ? "Escoge por dónde se mandó." : undefined}
        />
        {way === OTHER ? (
          <TextField
            label="¿Cómo se lo mandaste?"
            placeholder="Por ejemplo, impreso con el supervisor"
            maxLength={60}
            error={checked && !how ? "Escribe cómo se lo mandaste." : save.fields.via}
            {...form.field("other")}
          />
        ) : null}
        <DateField
          label="¿Qué día?"
          min={report.createdAt}
          max={now}
          error={checked && !on ? "Escoge el día en que se mandó." : save.fields.on}
          {...form.field("on")}
        />
        <Problem of={save.problem} />
      </Stack>
    </Dialog>
  );
}
