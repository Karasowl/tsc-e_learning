"use client";

/** Agregar a quien llegó sin estar invitado. También sin señal: se busca entre la gente que ya había llegado al teléfono. */
import { useState } from "react";
import type { PersonOption, SessionDetail } from "@/lib/contract";
import { plural } from "@/lib/format";
import { Button, Dialog, PeoplePicker, Segments, Stack, toast } from "@/ui";
import { markPeople, type Attendance } from "./attendance";

export function LateDialog({ session, rows, onClose }: { session: SessionDetail; rows: Attendance[]; onClose: () => void }) {
  const { service } = session;
  const [from, setFrom] = useState<"SERVICE" | "ANY">(service ? "SERVICE" : "ANY");
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [missing, setMissing] = useState(false);
  const listed = new Set(rows.map((row) => row.person.id));

  const add = () => {
    if (people.length === 0) {
      setMissing(true);
      return;
    }
    markPeople(
      session.id,
      people.map(({ id, name, jobTitle, photoUrl, employeeCode }) => ({
        person: { id, name, jobTitle, photoUrl, employeeCode },
        attended: true,
        practiceOk: null,
        notes: null
      }))
    );
    toast.ok(people.length === 1 ? `${people[0]?.name} ya está en la lista, con asistencia.` : `Agregaste a ${people.length} personas, con asistencia.`);
    onClose();
  };
  return (
    <Dialog
      open
      title="Agregar a quien llegó"
      lead="Entra a la lista con su asistencia marcada."
      onClose={onClose}
      dirty={people.length > 0}
      onSubmit={add}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit">
            {people.length > 0 ? `Agregar a ${plural(people.length, "persona", "personas")}` : "Agregar"}
          </Button>
        </>
      }
    >
      <Stack gap={4}>
        {service ? (
          <Segments
            label="¿De dónde viene?"
            value={from}
            onChange={setFrom}
            items={[
              { key: "SERVICE", label: "De este servicio" },
              { key: "ANY", label: "De cualquiera" }
            ]}
          />
        ) : null}
        <PeoplePicker
          label="¿Quién llegó?"
          value={people}
          onChange={(next) => {
            setPeople(next);
            setMissing(false);
          }}
          query={from === "SERVICE" && service ? { serviceId: service.id } : {}}
          blocked={(person) => (listed.has(person.id) ? "Ya está en la lista" : null)}
          error={missing ? "Escoge a quién agregar." : undefined}
        />
      </Stack>
    </Dialog>
  );
}
