"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { EllipsisVertical, type LucideIcon } from "lucide-react";
import { Link } from "@/lib/router";
import { IconButton } from "./button";
import { cx } from "./cx";
import styles from "./menu.module.css";

export type MenuItem =
  | {
      label: string;
      hint?: string;
      icon?: LucideIcon;
      onSelect?: () => void;
      href?: string;
      danger?: boolean;
      disabled?: boolean;
    }
  | "line"
  | null
  | false;

/** La pantalla puede venir todavía acomodándose cuando se abre. En ese rato el menú sigue a su botón, no se cierra. */
const SETTLING_MS = 300;

/** Mientras se mide. Con `visibility: hidden` el cursor no podría entrar al menú. */
const UNSEEN: CSSProperties = { opacity: 0 };

/**
 * Lo que se puede hacer con algo y no cabe como botón a la vista.
 *
 *   <Menu label="Más acciones" items={[{ label: "Duplicar", icon: Copy, onSelect: duplicate }, "line", { label: "Archivar", danger: true, onSelect: archive }]} />
 *
 * Lo principal de la pantalla nunca va escondido aquí.
 */
export function Menu({
  label,
  items,
  head,
  boxed,
  icon = EllipsisVertical,
  trigger
}: {
  label: string;
  items: MenuItem[];
  /** Encima de las opciones: de quién es la cuenta, por ejemplo. */
  head?: ReactNode;
  boxed?: boolean;
  icon?: LucideIcon;
  /** Un botón distinto a los tres puntos. */
  trigger?: (props: { "aria-expanded": boolean; "aria-haspopup": "menu"; onClick: () => void }) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties>(UNSEEN);
  const anchor = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const close = useCallback((focus = true) => {
    setOpen(false);
    setPlace(UNSEEN);
    if (focus) {
      anchor.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    }
  }, []);

  const settle = useCallback(() => {
    if (!anchor.current || !menu.current) {
      return;
    }
    const button = anchor.current.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = menu.current;
    const below = button.bottom + 6 + height <= window.innerHeight - 8;
    setPlace({
      top: below ? button.bottom + 6 : Math.max(8, button.top - 6 - height),
      left: Math.min(Math.max(12, button.right - width), window.innerWidth - width - 12)
    });
  }, []);

  useLayoutEffect(() => {
    if (open) {
      settle();
      menu.current?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus({ preventScroll: true });
    }
  }, [open, settle]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const openedAt = performance.now();
    const onDown = (event: Event) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target) && !anchor.current?.contains(event.target)) {
        close(false);
      }
    };
    const onMove = (event: Event) => {
      if (event.target instanceof Node && menu.current?.contains(event.target)) {
        return;
      }
      if (performance.now() - openedAt < SETTLING_MS) {
        settle();
      } else {
        close(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, close, settle]);

  const shown = items.filter((item) => item !== null && item !== false);
  if (shown.length === 0) {
    return null;
  }
  const props = { "aria-expanded": open, "aria-haspopup": "menu" as const, onClick: () => (open ? close() : setOpen(true)) };
  return (
    <span ref={anchor} className={styles.anchor}>
      {trigger ? trigger(props) : <IconButton icon={icon} label={label} boxed={boxed} {...props} />}
      {open
        ? // Fuera de donde está el botón: ni una tabla ni la barra de arriba la recortan.
          createPortal(
            <div
              ref={menu}
              role="menu"
              aria-label={label}
              className={styles.menu}
              style={place}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  close();
                } else if (event.key === "Tab") {
                  close(false);
                } else if (step) {
                  event.preventDefault();
                  const all = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? [])];
                  all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
                }
              }}
            >
              {head ? <div className={styles.head}>{head}</div> : null}
              {shown.map((item, index) => {
                if (item === "line") {
                  return <div key={index} role="separator" className={styles.line} />;
                }
                const { label: text, hint, icon: Icon, onSelect, href, danger, disabled } = item;
                const inside = (
                  <>
                    {Icon ? <Icon aria-hidden /> : null}
                    <span>
                      {text}
                      {hint ? <small>{hint}</small> : null}
                    </span>
                  </>
                );
                const look = cx(styles.item, danger && styles.danger);
                return href && !disabled ? (
                  <Link key={index} role="menuitem" tabIndex={-1} href={href} className={look} onClick={() => close(false)}>
                    {inside}
                  </Link>
                ) : (
                  <button
                    key={index}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className={look}
                    disabled={disabled}
                    onClick={() => {
                      close();
                      onSelect?.();
                    }}
                  >
                    {inside}
                  </button>
                );
              })}
            </div>,
            anchor.current?.closest("dialog") ?? document.body
          )
        : null}
    </span>
  );
}
