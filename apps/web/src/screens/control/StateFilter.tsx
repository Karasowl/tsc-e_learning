"use client";

/** Estados con su cantidad, para tocar el que se quiere ver. En el teléfono se recorren con el dedo. */
import { useEffect, useRef } from "react";
import { numberText } from "@/lib/format";
import { cx, type Look, type Tone } from "@/ui";
import styles from "../operations/status-filter.module.css";

const TONE: Partial<Record<Tone, string | undefined>> = { ok: styles.ok, warn: styles.warn, bad: styles.bad, info: styles.info };

type StateOption<K extends string> = { key: K; label: string; look?: Look; count: number | undefined };

export function StateFilter<K extends string>({
  label,
  items,
  value,
  onChange
}: {
  label: string;
  items: ReadonlyArray<StateOption<K>>;
  value: string;
  onChange: (key: K) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const known = items.some((item) => item.count !== undefined);
  // Se puede llegar con un estado ya escogido que en el teléfono queda fuera de la vista.
  useEffect(() => {
    const chip = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row.current && chip) {
      row.current.scrollTo({ left: chip.offsetLeft - (row.current.clientWidth - chip.offsetWidth) / 2 });
    }
  }, [value, known]);
  return (
    <div ref={row} role="group" aria-label={label} className={styles.states}>
      {items.map(({ key, label: name, look, count }) => {
        const Icon = look?.icon;
        return (
          <button key={key} type="button" className={cx(styles.state, count === 0 && styles.none)} aria-pressed={value === key} onClick={() => onChange(key)}>
            {Icon ? <Icon aria-hidden className={cx(count !== 0 && look && TONE[look.tone])} /> : null}
            {name} {count === undefined ? null : <strong>{numberText(count)}</strong>}
          </button>
        );
      })}
    </div>
  );
}
