import type { CSSProperties } from "react";
import { cx } from "@/ui/cx";
import styles from "./brand.module.css";

export const Shield = ({ height = 28 }: { height?: number }) => (
  <span className={styles.shield} style={{ "--height": `${height}px` } as CSSProperties} aria-hidden />
);

/** Escudo y nombre. `tall` es para la entrada y la pantalla de carga. */
export const Brand = ({ note, tall }: { note?: string; tall?: boolean }) => (
  <span className={cx(styles.brand, tall && styles.tall)}>
    <Shield height={tall ? 72 : 30} />
    <span className={styles.words}>
      <strong>CAPACITA</strong>
      {note ? <small>{note}</small> : null}
    </span>
  </span>
);
