"use client";

import { Check, CloudAlert, CloudUpload } from "lucide-react";
import type { ApiProblem } from "@/lib/api";
import { useDirtyGuard, type Autosave } from "@/lib/form";
import { Button } from "./button";
import { cx } from "./cx";
import styles from "./save.module.css";

/** Barra que sale en cuanto hay cambios, con Guardar y Descartar. También cuida la salida. */
export function SaveBar({
  dirty,
  busy,
  problem,
  onSave,
  onDiscard,
  label = "Guardar cambios"
}: {
  dirty: boolean;
  busy: boolean;
  problem?: ApiProblem | null;
  onSave: () => void;
  onDiscard: () => void;
  label?: string;
}) {
  useDirtyGuard(dirty);
  return dirty ? (
    <div className={styles.bar} role="region" aria-label="Cambios sin guardar" data-pinned>
      <span className={styles.text}>
        Tienes cambios sin guardar
        {problem ? <small role="alert">{problem.message}</small> : null}
      </span>
      <Button onClick={onDiscard} disabled={busy}>
        Descartar
      </Button>
      <Button variant="primary" onClick={onSave} busy={busy}>
        {label}
      </Button>
    </div>
  ) : null;
}

/** En qué va lo que se guarda solo. Uno por pantalla. */
export function SaveState({ of }: { of: Autosave }) {
  if (of.state === "failed") {
    return (
      <span className={cx(styles.state, styles.failed)} role="alert">
        <CloudAlert aria-hidden />
        {of.problem?.offline ? "Sin conexión. Se guarda al volver la señal." : (of.problem?.message ?? "No se pudo guardar.")}
        <Button variant="quiet" size="sm" onClick={() => void of.flush()}>
          Reintentar
        </Button>
      </span>
    );
  }
  const [Icon, text] = of.state === "saved" ? [Check, "Guardado"] : of.state === "blocked" ? [CloudAlert, "Sin guardar"] : [CloudUpload, "Guardando…"];
  return (
    <span className={styles.state} role="status">
      <Icon aria-hidden />
      {text}
    </span>
  );
}
