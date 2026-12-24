"use client";

import { useCallback, useEffect, useRef, type ComponentProps } from "react";
import { cx } from "@/ui";
import styles from "./question-form.module.css";

/**
 * Un renglón que crece con lo que se escribe: en el teléfono una opción larga no cabe en uno.
 * Enter sigue adelante. Con Mayúsculas baja de renglón.
 */
export function GrowingText({
  value,
  onChange,
  onEnter,
  className,
  ...rest
}: Omit<ComponentProps<"textarea">, "value" | "onChange"> & { value: string; onChange: (value: string) => void; onEnter: () => void }) {
  return (
    <span className={cx(styles.grow, className)} data-value={value}>
      <textarea
        autoComplete="off"
        enterKeyHint="next"
        {...rest}
        rows={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onEnter();
          }
        }}
      />
    </span>
  );
}

/**
 * Lleva el cursor al primero que exista de esos campos, por su `name`. Si apenas se va a dibujar
 * lo espera un momento, y después ya no: mover el cursor tarde sería quitárselo a quien escribe.
 */
export function useCursor<T extends HTMLElement>() {
  const box = useRef<T>(null);
  const wanted = useRef<{ names: string[]; until: number } | null>(null);
  const find = useCallback((names: string[]) => {
    const field = names.map((name) => box.current?.querySelector<HTMLElement>(`[name="${name}"]`)).find(Boolean);
    field?.focus();
    return Boolean(field);
  }, []);
  const go = useCallback(
    (...names: string[]) => {
      wanted.current = find(names) ? null : { names, until: performance.now() + 500 };
    },
    [find]
  );
  useEffect(() => {
    const waiting = wanted.current;
    if (waiting && (performance.now() > waiting.until || find(waiting.names))) {
      wanted.current = null;
    }
  });
  return { box, go };
}
export type Go = ReturnType<typeof useCursor>["go"];
