"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Badge } from "./pill";
import styles from "./tabs.module.css";

export type TabItem<K extends string> = {
  key: K;
  label: string;
  icon?: LucideIcon;
  count?: number | undefined;
  /** Cuántas cosas esperan algo ahí. Sale en rojo. */
  pending?: number | undefined;
};

/**
 * Pestañas de una pantalla. Van atadas a la dirección para que se pueda compartir y volver:
 *
 *   const [query, setQuery] = useQuery({ vista: "cursos" });
 *   <Tabs label="Expediente" items={[...]} value={query.vista} onChange={(vista) => setQuery({ vista })}>{...}</Tabs>
 */
export function Tabs<K extends string>({
  label,
  items,
  value,
  onChange,
  children
}: {
  label: string;
  items: ReadonlyArray<TabItem<K>>;
  value: K | (string & {});
  onChange: (key: K) => void;
  /** Lo de la pestaña abierta. */
  children?: ReactNode;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const active = items.find((item) => item.key === value)?.key ?? items[0]?.key;
  useEffect(() => {
    const row = list.current;
    const tab = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (row && tab) {
      row.scrollTo({ left: tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
    }
  }, [active]);
  const move = (step: number) => {
    const index = items.findIndex((item) => item.key === active);
    const next = items[(index + step + items.length) % items.length];
    if (next) {
      onChange(next.key);
      list.current?.querySelector<HTMLElement>(`[data-tab="${next.key}"]`)?.focus();
    }
  };
  return (
    <>
      <div ref={list} role="tablist" aria-label={label} className={styles.tabs}>
        {items.map(({ key, label: text, icon: Icon, count, pending }) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`${id}-${key}`}
            data-tab={key}
            aria-selected={key === active}
            aria-controls={`${id}-panel`}
            tabIndex={key === active ? 0 : -1}
            className={styles.tab}
            onClick={() => onChange(key)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                move(event.key === "ArrowRight" ? 1 : -1);
              }
            }}
          >
            {Icon ? <Icon aria-hidden /> : null}
            {text}
            {count !== undefined ? <span className={styles.count}>{count}</span> : null}
            {pending ? <Badge count={pending} /> : null}
          </button>
        ))}
      </div>
      {children !== undefined ? (
        <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${active}`}>
          {children}
        </div>
      ) : null}
    </>
  );
}

/** Dos o tres formas de ver lo mismo. */
export function Segments<K extends string>({
  label,
  items,
  value,
  onChange
}: {
  label: string;
  items: ReadonlyArray<{ key: K; label: string; icon?: LucideIcon }>;
  value: K;
  onChange: (key: K) => void;
}) {
  return (
    <div role="group" aria-label={label} className={styles.segments} data-snug="">
      {items.map(({ key, label: text, icon: Icon }) => (
        <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>
          {Icon ? <Icon aria-hidden /> : null}
          {text}
        </button>
      ))}
    </div>
  );
}
