"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { ClientRow, ServiceLabel, ServiceRow } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { useForm } from "@/lib/form";
import { plural } from "@/lib/format";
import { refreshAssignments } from "@/parts/assignments";
import { Button, Choice, Dialog, Problem, SelectField, Stack } from "@/ui";
import { Named } from "./pieces";
import styles from "./clients.module.css";

type What = "new" | "same" | "later";
type Answer = { what: What; clientId: string; serviceId: string };

/** Los servicios que cada persona traía escritos a mano se vuelven servicios de verdad, con su gente adentro. */
export function LabelsDialog({ labels, onClose }: { labels: ServiceLabel[]; onClose: () => void }) {
  const clients = useApi<ClientRow[]>("/clients", { status: "ACTIVE" });
  const services = useApi<ServiceRow[]>("/services", { status: "ACTIVE" });
  const form = useForm<Record<string, Answer>>(
    Object.fromEntries(
      labels.map(({ label, suggestion }) => [label, { what: suggestion ? "same" : "new", clientId: "", serviceId: suggestion?.id ?? "" }])
    )
  );
  const [checked, setChecked] = useState(false);
  const chosen = Object.entries(form.values).filter(([, answer]) => answer.what !== "later");
  const incomplete = chosen.some(([, answer]) => answer.what === "same" && !answer.serviceId);

  const save = useAction(
    () =>
      api.post<{ services: number; people: number }>("/services/from-labels", {
        labels: chosen.map(([label, { what, clientId, serviceId }]) =>
          what === "same" ? { label, serviceId } : { label, clientId: clientId || null }
        )
      }),
    {
      ok: (done) => `${plural(done.services, "servicio registrado", "servicios registrados")}, con ${plural(done.people, "persona", "personas")}`,
      inline: true,
      onDone: () => {
        refreshAssignments();
        refresh("/clients");
        onClose();
      }
    }
  );
  return (
    <Dialog
      open
      size="large"
      title="Registrar servicios escritos a mano"
      lead="Di qué es cada nombre. Su gente entra sola al servicio y se le asignan los cursos que pide."
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => {
        setChecked(true);
        if (!incomplete) {
          void save.run();
        }
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy} disabled={chosen.length === 0}>
            {chosen.length === 0 ? "Registrar" : `Registrar ${plural(chosen.length, "servicio", "servicios")}`}
          </Button>
        </>
      }
    >
      <Stack>
        {labels.map(({ label, people }) => {
          const answer = form.values[label];
          if (!answer) {
            return null;
          }
          const change = (patch: Partial<Answer>) => form.set({ [label]: { ...answer, ...patch } });
          return (
            <section key={label} className={styles.label} aria-label={label}>
              <Named detail={plural(people, "persona lo tiene escrito", "personas lo tienen escrito")}>{label}</Named>
              <Choice<What>
                label={`¿Qué es ${label}?`}
                hideLabel
                columns={3}
                value={answer.what}
                onChange={(what) => change({ what })}
                options={[
                  { value: "new", label: "Un servicio nuevo" },
                  { value: "same", label: "Uno ya registrado" },
                  { value: "later", label: "Dejarlo para después" }
                ]}
              />
              {answer.what === "new" ? (
                <SelectField
                  label="¿De qué cliente es?"
                  optional
                  empty="Sin cliente por ahora"
                  value={answer.clientId}
                  onChange={(clientId) => change({ clientId })}
                  options={(clients.data ?? []).map((client) => ({ value: client.id, label: client.name }))}
                />
              ) : answer.what === "same" ? (
                <SelectField
                  label="¿Cuál es?"
                  empty="Escoge el servicio"
                  error={checked && !answer.serviceId ? "Escoge el servicio, o déjalo para después." : undefined}
                  value={answer.serviceId}
                  onChange={(serviceId) => change({ serviceId })}
                  options={(services.data ?? []).map(({ id, name, client }) => ({ value: id, label: client ? `${name}, ${client.name}` : name }))}
                />
              ) : null}
            </section>
          );
        })}
        <Problem of={save.problem ?? clients.problem ?? services.problem} />
      </Stack>
    </Dialog>
  );
}
