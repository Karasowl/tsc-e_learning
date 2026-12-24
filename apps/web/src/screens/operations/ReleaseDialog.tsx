"use client";

/** Liberar el examen de quien ya fue reforzado: cómo se hizo y qué se repasó. */
import { useState } from "react";
import { MapPin, Phone, Smartphone, Video } from "lucide-react";
import { api } from "@/lib/api";
import type { ReinforcementDetail, ReinforcementMethod } from "@/lib/contract";
import { firstName, listText } from "@/lib/format";
import { weakTopics } from "@/parts/rows";
import { Button, Choice, Dialog, METHOD_LABEL, Problem, Stack, TextArea } from "@/ui";
import { reinforcementPath, useReinforcementChange, type Changes } from "./reinforcement-change";

const METHODS = [
  { value: "EN_SITIO", icon: MapPin },
  { value: "LLAMADA", icon: Phone },
  { value: "VIDEOLLAMADA", icon: Video },
  { value: "PLATAFORMA", icon: Smartphone }
] as const satisfies ReadonlyArray<{ value: ReinforcementMethod; icon: typeof MapPin }>;

export function ReleaseDialog({ of: item, onClose, onDone, onGone }: Changes & { of: ReinforcementDetail; onClose: () => void }) {
  const [method, setMethod] = useState<ReinforcementMethod | null>(null);
  const [notes, setNotes] = useState("");
  const [missing, setMissing] = useState(false);
  const name = firstName(item.person.name);
  const topics = listText(weakTopics(item), 2);
  const release = useReinforcementChange(
    (input: { method: ReinforcementMethod; notes?: string }) => api.post<ReinforcementDetail>(`${reinforcementPath(item.id)}/release`, input),
    { inline: true, ok: () => `Examen liberado. Ya le avisamos a ${name} que lo puede presentar otra vez.`, onDone, onGone }
  );
  const submit = () => {
    setMissing(method === null);
    if (method) {
      void release.run({ method, ...(notes.trim() ? { notes: notes.trim() } : {}) });
    }
  };
  return (
    <Dialog
      open
      title={`Liberar el examen de ${item.person.name}`}
      lead={`${item.course.title}. Le llega un aviso de que ya lo puede presentar otra vez.`}
      onClose={onClose}
      dirty={notes.trim() !== ""}
      onSubmit={submit}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={release.busy}>
            Liberar examen
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        <Choice
          label="¿Cómo lo reforzaste?"
          columns={2}
          value={method}
          onChange={(next) => {
            setMethod(next);
            setMissing(false);
          }}
          options={METHODS.map(({ value, icon }) => ({ value, icon, label: METHOD_LABEL[value] }))}
          error={missing ? "Escoge cómo lo reforzaste." : release.fields.method}
        />
        <TextArea
          label="¿Qué repasaron?"
          hint="Lo ve quien lo refuerce después. La persona no lo ve."
          placeholder={topics ? `Por ejemplo: vimos ${topics}, y me lo explicó con sus palabras.` : "Por ejemplo: vimos los pasos otra vez y me los explicó con sus palabras."}
          value={notes}
          onChange={setNotes}
          rows={3}
          maxLength={1000}
          optional
          error={release.fields.notes}
        />
        <Problem of={release.problem} />
      </Stack>
    </Dialog>
  );
}
