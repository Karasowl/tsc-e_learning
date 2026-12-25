"use client";

/** Cómo se acomodan las piezas en una pantalla. */
import type { CSSProperties, ReactNode } from "react";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { numberText } from "@/lib/format";
import { goBack, Link } from "@/lib/router";
import { cx } from "./cx";
import styles from "./layout.module.css";

/** Pasos de espacio: 1 = 4 px, 2 = 8, 3 = 12, 4 = 16, 5 = 20, 6 = 24, 8 = 32. */
type Gap = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 8;
const gapStyle = (gap: Gap): CSSProperties => ({ gap: gap === 0 ? 0 : `var(--s-${gap})` });

type Box = { children: ReactNode; gap?: Gap; className?: string };

/** Una cosa debajo de otra. */
export function Stack({ children, gap = 4, className }: Box) {
  return (
    <div className={cx(styles.stack, className)} style={gapStyle(gap)}>
      {children}
    </div>
  );
}

/** Una cosa al lado de otra. Si no caben, bajan (salvo con `tight`). */
export function Row({
  children,
  gap = 3,
  top,
  between,
  end,
  tight,
  className
}: Box & { top?: boolean; between?: boolean; end?: boolean; tight?: boolean }) {
  return (
    <div
      className={cx(styles.row, top && styles.top, between && styles.between, end && styles.end, tight && styles.tight, className)}
      style={gapStyle(gap)}
    >
      {children}
    </div>
  );
}

/** Dentro de un Row, ocupa lo que sobra. */
export const Grow = ({ children }: { children: ReactNode }) => <div className={styles.grow}>{children}</div>;

/** Cuantas columnas quepan, cada una de `min` píxeles o más. */
export function Grid({ children, min = 280, gap = 4, className }: Box & { min?: number }) {
  return (
    <div className={cx(styles.grid, className)} style={{ ...gapStyle(gap), "--min": `${min}px` } as CSSProperties}>
      {children}
    </div>
  );
}

/** Contenido y columna lateral. La lateral baja en el teléfono. */
export function Split({ children, side, width = 340, sticky }: { children: ReactNode; side: ReactNode; width?: number; sticky?: boolean }) {
  return (
    <div className={styles.split} style={{ "--side": `${width}px` } as CSSProperties}>
      <div>{children}</div>
      <aside className={cx(sticky && styles.sticky)}>{side}</aside>
    </div>
  );
}

type CardProps = {
  children: ReactNode;
  /** Sin espacio adentro: para listas, tablas e imágenes que llegan a la orilla. */
  flush?: boolean;
  roomy?: boolean;
  /** featured: lo más importante de la pantalla. sunken: lo secundario. */
  tone?: "featured" | "sunken" | undefined;
  /** Toda la tarjeta es un enlace. */
  href?: string | undefined;
  className?: string;
  id?: string;
};

export function Card({ children, flush, roomy, tone, href, className, id }: CardProps) {
  const look = cx(styles.card, flush && styles.flush, roomy && styles.roomy, tone && styles[tone], href !== undefined && styles.link, className);
  return href === undefined ? (
    <div className={look} id={id}>
      {children}
    </div>
  ) : (
    <Link href={href} className={look} id={id}>
      {children}
    </Link>
  );
}

/** Un apartado con su título. */
export function Section({
  title,
  icon: Icon,
  count,
  lead,
  action,
  children,
  level = 2,
  id
}: {
  title: ReactNode;
  icon?: LucideIcon;
  count?: number | undefined;
  lead?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  level?: 2 | 3;
  id?: string;
}) {
  const Title = level === 2 ? "h2" : "h3";
  return (
    <section className={styles.section} id={id}>
      <div className={styles.sectionHead}>
        <Title>
          {Icon ? <Icon aria-hidden /> : null}
          <span>{title}</span>
          {count !== undefined ? <span className={styles.count}>{numberText(count)}</span> : null}
        </Title>
        {action ? <div className={styles.sectionAction}>{action}</div> : null}
      </div>
      {lead ? <p className={styles.sectionLead}>{lead}</p> : null}
      {children}
    </section>
  );
}

/** El contenido de una pantalla. narrow: leer y llenar. normal. wide: tablas y tableros. */
export function Page({ children, width = "normal" }: { children: ReactNode; width?: "narrow" | "normal" | "wide" }) {
  return <div className={cx(styles.page, styles[width])}>{children}</div>;
}

/** Título de la pantalla, con su regreso y sus acciones. */
export function PageHeader({
  title,
  back,
  lead,
  badge,
  actions
}: {
  title: ReactNode;
  /** A dónde regresa si se entró directo. Si no, vuelve a la pantalla anterior. */
  back?: { href: string; label: string };
  lead?: ReactNode;
  /** Estado junto al título. */
  badge?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.headerText}>
        {back ? <BackLink {...back} /> : null}
        <div className={styles.title}>
          <h1>{title}</h1>
          {badge}
        </div>
        {lead ? <div className={styles.lead}>{lead}</div> : null}
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </header>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      className={styles.back}
      onClick={(event) => {
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey) {
          event.preventDefault();
          goBack(href);
        }
      }}
    >
      <ChevronLeft aria-hidden />
      {label}
    </a>
  );
}

/** Datos sueltos de algo: `<Facts items={[["Horas", "4"], ["Vence", "3 mar 2027"]]} />`. Lo vacío no sale. */
export function Facts({ items }: { items: Array<[ReactNode, ReactNode] | null | false> }) {
  return (
    <dl className={styles.facts}>
      {items.map((item, index) =>
        item && item[1] !== null && item[1] !== undefined && item[1] !== "" ? (
          <div key={index}>
            <dt>{item[0]}</dt>
            <dd>{item[1]}</dd>
          </div>
        ) : null
      )}
    </dl>
  );
}

/** Lista de renglones dentro de una tarjeta. */
export const List = ({ children, label }: { children: ReactNode; label?: string }) => (
  <ul className={styles.list} aria-label={label}>
    {children}
  </ul>
);

/**
 * Un renglón. Con `href` o `onClick` todo el renglón se toca.
 * `start` va a la izquierda (foto, icono), `status` es su etiqueta de estado (baja si no
 * cabe) y `end` va siempre a la derecha (un número, un botón).
 */
export function ListItem({
  title,
  detail,
  start,
  status,
  end,
  href,
  onClick
}: {
  title: ReactNode;
  detail?: ReactNode;
  start?: ReactNode;
  status?: ReactNode;
  end?: ReactNode;
  href?: string | null | undefined;
  onClick?: () => void;
}) {
  const inside = (
    <>
      {start}
      <span className={styles.itemText}>
        <strong>{title}</strong>
        {detail ? <small>{detail}</small> : null}
        {status ? <span className={styles.itemStatusBelow}>{status}</span> : null}
      </span>
      {status ? <span className={styles.itemStatus}>{status}</span> : null}
      {end}
      {href || onClick ? <ChevronRight aria-hidden /> : null}
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} className={styles.item}>
          {inside}
        </Link>
      ) : onClick ? (
        <button type="button" className={styles.item} onClick={onClick}>
          {inside}
        </button>
      ) : (
        <div className={styles.item}>{inside}</div>
      )}
    </li>
  );
}

export type TileTone = "neutral" | "red" | "ok" | "warn" | "bad" | "info";
const TILE: Record<TileTone, string | undefined> = {
  neutral: undefined,
  red: styles.tileRed,
  ok: styles.tileOk,
  warn: styles.tileWarn,
  bad: styles.tileBad,
  info: styles.tileInfo
};

/** Icono dentro de un cuadro de color suave. */
export const IconTile = ({ icon: Icon, tone = "neutral" }: { icon: LucideIcon; tone?: TileTone }) => (
  <span className={cx(styles.tile, TILE[tone])}>
    <Icon aria-hidden />
  </span>
);

/** Texto secundario. */
export const Soft = ({ children, small }: { children: ReactNode; small?: boolean }) => (
  <span className={cx(styles.soft, small && styles.small)}>{children}</span>
);
export const Strong = ({ children }: { children: ReactNode }) => <span className={styles.strong}>{children}</span>;
