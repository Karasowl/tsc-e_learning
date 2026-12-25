"use client";

/** Los estados de las asignaciones con su cantidad, para tocar el que se quiere ver. */
import { useEffect, useRef } from "react";
import type { AssignmentsPage, TrainingStatus } from "@/lib/contract";
import { numberText } from "@/lib/format";
import { cx, TRAINING, type Tone } from "@/ui";
import styles from "./status-filter.module.css";

/** Primero lo que va mal. */
const ORDER: TrainingStatus[] = ["OVERDUE", "REINFORCEMENT", "EXPIRED", "WAITING_SESSION", "NOT_STARTED", "IN_PROGRESS", "COMPLETED", "SUSPENDED"];
const LABEL: Record<TrainingStatus, string> = {
  OVERDUE: "Fuera de plazo",
  REINFORCEMENT: "Por reforzar",
  EXPIRED: "Vencidas",
  WAITING_SESSION: "Esperan capacitación",
  NOT_STARTED: "Sin empezar",
  IN_PROGRESS: "En curso",
  COMPLETED: "Acreditadas",
  SUSPENDED: "En pausa"
};
const TONE: Partial<Record<Tone, string | undefined>> = { ok: styles.ok, warn: styles.warn, bad: styles.bad, info: styles.info };

export function StatusFilter({ counts, value, onChange }: { counts: AssignmentsPage["counts"] | undefined; value: string; onChange: (status: string) => void }) {
  const row = useRef<HTMLDivElement>(null);
  // Se puede llegar con un estado ya escogido que en el teléfono queda fuera de la vista.
  useEffect(() => {
    const chip = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row.current && chip) {
      row.current.scrollTo({ left: chip.offsetLeft - (row.current.clientWidth - chip.offsetWidth) / 2 });
    }
  }, [value, counts === undefined]);
  const all = counts && ORDER.reduce((sum, status) => sum + counts[status], 0);
  return (
    <div ref={row} role="group" aria-label="Estado" className={styles.states}>
      <button type="button" className={styles.state} aria-pressed={value === ""} onClick={() => onChange("")}>
        Todas {all === undefined ? null : <strong>{numberText(all)}</strong>}
      </button>
      {ORDER.map((status) => {
        const { icon: Icon, tone } = TRAINING[status];
        const count = counts?.[status];
        return (
          <button
            key={status}
            type="button"
            className={cx(styles.state, count === 0 && styles.none)}
            aria-pressed={value === status}
            onClick={() => onChange(value === status ? "" : status)}
          >
            <Icon aria-hidden className={cx(count !== 0 && TONE[tone])} />
            {LABEL[status]} {count === undefined ? null : <strong>{numberText(count)}</strong>}
          </button>
        );
      })}
    </div>
  );
}
