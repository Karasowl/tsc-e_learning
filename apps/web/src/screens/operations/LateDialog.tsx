"use client";

/** Agregar a quien llegó sin estar invitado. También sin señal: se busca entre la gente que ya había llegado al teléfono. */
import { useState } from "react";
import type { PersonOption, SessionDetail } from "@/lib/contract";
import { plural } from "@/lib/format";
import { pendingMarks, sendMarks } from "@/lib/roll-call";
import { Button, Dialog, PeoplePicker, Segments, Stack, toast } from "@/ui";
import { markPeople, type Attendance } from "./attendance";
import { Refused } from "./Refused";

/** Con señal la respuesta llega antes. Si no, la marca se queda en el teléfono y se manda sola. */
const PATIENCE_MS = 5_000;

export function LateDialog({ session, rows, onClose }: { session: SessionDetail; rows: Attendance[]; onClose: () => void }) {
  const { service, instructor } = session;
  const [from, setFrom] = useState<"SERVICE" | "ANY">(service ? "SERVICE" : "ANY");
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const inList = (id: string) => rows.find((row) => row.person.id === id);

  const add = async () => {
    if (people.length === 0) {
      setMissing(true);
      return;
    }
    setBusy(true);
    markPeople(
      session.id,
      people.map(({ id, name, jobTitle, photoUrl, employeeCode }) => ({
        person: { id, name, jobTitle, photoUrl, employeeCode },
        attended: true,
        practiceOk: null,
        notes: null
      }))
    );
    // A quien no se le puede agregar se dice aquí mismo, no cuando la ventana ya se cerró.
    await Promise.race([sendMarks(), new Promise((go) => setTimeout(go, PATIENCE_MS))]);
    setBusy(false);
    const marks = pendingMarks(session.id);
    const added = people.filter(({ id }) => marks[id]?.problem === undefined);
    if (added.length > 0) {
      toast.ok(added.length === 1 ? `${added[0]?.name} ya está en la lista, con asistencia.` : `Agregaste a ${added.length} personas, con asistencia.`);
    }
    if (added.length === people.length) {
      onClose();
    } else {
      setPeople([]);
    }
  };
  return (
    <Dialog
      open
      title="Agregar a quien llegó"
      lead="Entra a la lista con su asistencia marcada."
      onClose={onClose}
      dirty={people.length > 0}
      onSubmit={() => void add()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={busy}>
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
          blocked={({ id }) => (id === instructor?.id ? "Es quien la da" : inList(id)?.refused ? "No se pudo agregar" : inList(id) ? "Ya está en la lista" : null)}
          error={missing ? "Escoge a quién agregar." : undefined}
        />
        <Refused session={session} />
      </Stack>
    </Dialog>
  );
}
