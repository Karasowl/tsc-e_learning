"use client";

/**
 * La hoja de las pantallas de antes de entrar. En el teléfono va directo sobre el fondo, sin
 * gastar orillas. En pantalla grande lleva su marco.
 */
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/ui";
import styles from "./door.module.css";

export const Door = ({ children, width = 480 }: { children: ReactNode; width?: number }) => (
  <div className={styles.door} style={{ "--width": `${width}px` } as CSSProperties}>
    {children}
  </div>
);

/** Qué es esto o qué pasó. `fresh`: acaba de cambiar por algo que hizo la persona, y se lee en voz alta. */
export function DoorHead({
  icon: Icon,
  tone,
  title,
  children,
  fresh
}: {
  icon?: LucideIcon;
  tone?: "ok" | "warn" | "bad";
  title: string;
  children?: ReactNode;
  fresh?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (fresh) {
      heading.current?.focus();
    }
  }, [fresh]);
  return (
    <header className={styles.head}>
      {Icon ? (
        <span className={cx(styles.mark, tone && styles[tone])}>
          <Icon aria-hidden />
        </span>
      ) : null}
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {children ? <p>{children}</p> : null}
    </header>
  );
}
