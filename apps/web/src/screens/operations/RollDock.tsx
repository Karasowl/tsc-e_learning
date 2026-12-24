"use client";

/** Abajo y siempre a la vista: cuántos van, si ya está guardado y el botón para cerrar. */
import { useState } from "react";
import { Check, CloudOff, CloudUpload } from "lucide-react";
import type { SessionDetail } from "@/lib/contract";
import { plural } from "@/lib/format";
import { pendingMarks, sendMarks, useMarksWaiting } from "@/lib/roll-call";
import { Button, cx, toast } from "@/ui";
import type { Attendance } from "./attendance";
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
  const pending = rows.filter((row) => row.pending).length;
  const marked = rows.filter((row) => row.attended !== null).length;
  const present = rows.filter((row) => row.attended).length;
  const closed = session.status === "DONE";

  /** Se cierra con lo que ya llegó, no con lo que sigue en el teléfono. */
  const close = async () => {
    setSending(true);
    await sendMarks();
    setSending(false);
    const left = Object.keys(pendingMarks(session.id)).length;
    if (left === 0) {
      onClose();
    } else {
      toast.info(`Falta mandar ${plural(left, "marca", "marcas")}. En cuanto lleguen la puedes cerrar.`);
    }
  };
  const [Icon, state] =
    pending === 0
      ? [Check, "Guardado"]
      : waiting
        ? [CloudOff, `${plural(pending, "marca", "marcas")} en este teléfono. Se ${pending === 1 ? "manda sola" : "mandan solas"}.`]
        : [CloudUpload, "Guardando…"];
  return (
    <div className={styles.dock} role="region" aria-label="Avance de la lista">
      <div className={styles.progress}>
        <strong>
          {marked === 0
            ? "Toca Asistió o Faltó en cada persona"
            : marked < rows.length
              ? `${marked} de ${rows.length} marcados`
              : `${present === 1 ? "Asistió" : "Asistieron"} ${present} de ${rows.length}`}
        </strong>
        {marked === 0 && pending === 0 ? null : (
          <span className={cx(styles.saved, waiting && pending > 0 && styles.held)} role="status">
            <Icon aria-hidden />
            {state}
          </span>
        )}
      </div>
      {closed ? (
        <Button size="lg" onClick={onDone}>
          Terminar de corregir
        </Button>
      ) : marked === 0 ? null : (
        <Button variant="primary" size="lg" busy={sending} onClick={() => void close()}>
          Cerrar capacitación
        </Button>
      )}
    </div>
  );
}
