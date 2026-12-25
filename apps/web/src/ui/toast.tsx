"use client";

import { useEffect, useRef } from "react";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { Button, IconButton } from "./button";
import { cx } from "./cx";
import { createStore } from "./store";
import styles from "./toast.module.css";

type Toast = { id: number; tone: "ok" | "bad" | "info"; text: string; action?: { label: string; run: () => void } | undefined };

const store = createStore<Toast[]>([]);
let lastId = 0;

const dismiss = (id: number) => store.set((toasts) => toasts.filter((toast) => toast.id !== id));

function show(tone: Toast["tone"], text: string, action?: Toast["action"]) {
  const id = ++lastId;
  // El mismo aviso repetido no se amontona.
  store.set((toasts) => [...toasts.filter((toast) => toast.text !== text), { id, tone, text, action }].slice(-3));
  // Tiempo para leerlo con calma: más largo cuanto más diga.
  const forget = () => dismiss(id);
  setTimeout(forget, Math.max(tone === "bad" ? 6000 : 3500, text.length * 70) + (action ? 4000 : 0));
  return forget;
}

/** Avisos cortos que salen abajo y se van solos: `toast.ok("Guardado")`. Regresan cómo quitarlos antes. */
export const toast = {
  ok: (text: string, action?: Toast["action"]) => show("ok", text, action),
  error: (text: string, action?: Toast["action"]) => show("bad", text, action),
  info: (text: string, action?: Toast["action"]) => show("info", text, action)
};

const ICON = { ok: CircleCheck, bad: CircleAlert, info: Info };

export function Toasts() {
  const toasts = store.use();
  const tray = useRef<HTMLDivElement>(null);
  const newest = toasts.at(-1)?.id;
  // Encima de todo, también de una ventana abierta. Se vuelve a mostrar para quedar hasta arriba.
  useEffect(() => {
    const element = tray.current;
    if (!element?.showPopover) {
      return;
    }
    if (element.matches(":popover-open")) {
      element.hidePopover();
    }
    if (newest) {
      element.showPopover();
    }
  }, [newest]);
  return (
    <div ref={tray} popover="manual" className={styles.tray} role="status" aria-live="polite">
      {toasts.map((toast) => {
        const Icon = ICON[toast.tone];
        return (
          <div key={toast.id} className={cx(styles.toast, styles[toast.tone])}>
            <Icon aria-hidden size={20} />
            <span>{toast.text}</span>
            {toast.action ? (
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  dismiss(toast.id);
                  toast.action?.run();
                }}
              >
                {toast.action.label}
              </Button>
            ) : null}
            <IconButton icon={X} label="Cerrar aviso" onClick={() => dismiss(toast.id)} />
          </div>
        );
      })}
    </div>
  );
}
