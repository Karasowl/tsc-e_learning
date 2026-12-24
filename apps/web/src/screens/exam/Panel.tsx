"use client";

/** Un aviso a media pantalla: qué pasó y qué se puede hacer. */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/ui";
import styles from "./panel.module.css";

export function Panel({
  icon: Icon,
  title,
  children,
  actions,
  busy,
  full
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  /** Algo está en marcha: el icono gira. */
  busy?: boolean;
  /** Va solo, sin el menú de la app alrededor. */
  full?: boolean;
}) {
  return (
    <div className={cx(styles.panel, full && styles.full)}>
      <span className={styles.icon}>
        <Icon aria-hidden className={busy ? styles.spin : undefined} />
      </span>
      <div role="status" className={styles.text}>
        <h1>{title}</h1>
        {children}
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </div>
  );
}
