"use client";

/** Abajo y siempre a la vista: cuántos van, si ya está guardado y el botón para cerrar. */
import { useState } from "react";
import { Check, CloudOff, CloudUpload, TriangleAlert } from "lucide-react";
import { api } from "@/lib/api";
import type { PersonRef, SessionDetail, SessionInput } from "@/lib/contract";
import { fill, refresh, useAction } from "@/lib/data";
import { plural } from "@/lib/format";
import { pendingMarks, sendMarks, sessionPath, useMarksWaiting } from "@/lib/roll-call";
import { useMe } from "@/lib/session";
import { Button, confirmAction, cx, toast } from "@/ui";
import { closerOf, type Attendance } from "./attendance";
import { REFUSED_ID } from "./RollCall";
import styles from "./roll-call.module.css";

export function RollDock({
  session,
  rows,
  onClose,
  onDone
}: {
  session: SessionDetail;
  rows: Attendance[];
  onClose: () => void;
  /** Terminó de corregir una que ya estaba cerrada. */
  onDone: () => void;
}) {
  const [sending, setSending] = useState(false);
  const waiting = useMarksWaiting();
  const closer = closerOf(session, useMe());
  const marked = rows.filter((row) => row.attended !== null).length;
  const present = rows.filter((row) => row.attended).length;

  /** Se cierra con lo que ya llegó, no con lo que sigue en el teléfono. */
  const close = async () => {
    setSending(true);
    await sendMarks();
    setSending(false);
    const left = Object.values(pendingMarks(session.id));
    if (left.some((mark) => mark.problem !== undefined)) {
      toast.error("Antes de cerrarla, resuelve lo que no se guardó.");
      document.getElementById(REFUSED_ID)?.scrollIntoView({ block: "center" });
    } else if (left.length > 0) {
      toast.info(`Falta mandar ${plural(left.length, "marca", "marcas")}. En cuanto lleguen la puedes cerrar.`);
    } else {
      onClose();
    }
  };
  return (
    <div className={styles.dock} role="region" aria-label="Avance de la lista" data-pinned>
      <div className={styles.progress}>
        <strong>
          {marked === 0
            ? "Toca Asistió o Faltó en cada persona"
            : marked < rows.length
              ? `${marked} de ${rows.length} marcados`
              : `${present === 1 ? "Asistió" : "Asistieron"} ${present} de ${rows.length}`}
        </strong>
        <SavedState rows={rows} waiting={waiting} started={marked > 0} />
      </div>
      {session.status === "DONE" ? (
        <Button size="lg" onClick={onDone}>
          Terminar de corregir
        </Button>
      ) : closer ? (
        <Closer session={session} closer={closer} />
      ) : marked === 0 ? null : (
        <Button variant="primary" size="lg" busy={sending} onClick={() => void close()}>
          Cerrar capacitación
        </Button>
      )}
    </div>
  );
}

function SavedState({ rows, waiting, started }: { rows: Attendance[]; waiting: boolean; started: boolean }) {
  const refused = rows.filter((row) => row.refused).length;
  const unsent = rows.filter((row) => row.pending && !row.refused).length;
  if (!started && unsent === 0 && refused === 0) {
    return null;
  }
  const [Icon, text, tone] =
    refused > 0
      ? [TriangleAlert, `${plural(refused, "persona", "personas")} sin guardar`, styles.lost]
      : unsent === 0
        ? [Check, "Guardado", undefined]
        : waiting
          ? [CloudOff, `${plural(unsent, "marca", "marcas")} en este teléfono. Se ${unsent === 1 ? "manda sola" : "mandan solas"}.`, styles.held]
          : [CloudUpload, "Guardando…", undefined];
  return (
    <span className={cx(styles.saved, tone)} role="status">
      <Icon aria-hidden />
      {text}
    </span>
  );
}

/** La cierra otra persona. Si al final la dio quien pasa lista, la pone a su nombre y la cierra. */
function Closer({ session: { id, title }, closer }: { session: SessionDetail; closer: PersonRef }) {
  const me = useMe();
  const take = useAction(
    async () => {
      // La lista de invitados va completa: con la que se ve aquí se quitaría a quien sumaron hace un momento.
      const { startsAt, attendances } = await api.get<SessionDetail>(sessionPath(id));
      const others = attendances.map((item) => item.person.id).filter((person) => person !== me.id);
      const input: SessionInput = { title, startsAt, instructorId: me.id, userIds: others };
      return api.put<SessionDetail>(sessionPath(id), input);
    },
    {
      ok: "Quedó a tu nombre. Ya la puedes cerrar.",
      onDone: (saved) => {
        fill(sessionPath(id), saved);
        refresh("/sessions?");
      }
    }
  );
  const ask = async () => {
    const sure = await confirmAction({
      title: `¿Poner ${title} a tu nombre?`,
      body: `Ahora está a nombre de ${closer.name}. Hazlo solo si la diste tú: tu firma sale en las constancias de quienes asistieron.`,
      confirm: "Sí, la di yo"
    });
    if (sure) {
      void take.run();
    }
  };
  return (
    <div className={styles.closer}>
      <span>La cierra {closer.name}, que es quien la imparte.</span>
      <Button busy={take.busy} onClick={() => void ask()}>
        La di yo
      </Button>
    </div>
  );
}
