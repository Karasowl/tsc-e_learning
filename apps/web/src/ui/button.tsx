"use client";

import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { LoaderCircle, type LucideIcon } from "lucide-react";
import { Link, type NavigateOptions } from "@/lib/router";
import styles from "./button.module.css";
import { cx } from "./cx";

type Look = {
  /** primary: lo principal de la pantalla (uno solo). quiet: sin fondo. danger: quita o cancela algo. */
  variant?: "primary" | "secondary" | "quiet" | "danger" | "whatsapp" | undefined;
  size?: "sm" | "md" | "lg" | undefined;
  icon?: LucideIcon | undefined;
  iconEnd?: LucideIcon | undefined;
  /** A todo lo ancho. */
  wide?: boolean | undefined;
  /** Está trabajando: gira y no deja tocarlo otra vez. */
  busy?: boolean | undefined;
  children: ReactNode;
};
type ButtonProps = Look &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> &
  NavigateOptions & {
    /** Con dirección se vuelve un enlace. */
    href?: string | undefined;
    target?: "_blank" | undefined;
  };

/**
 * Un botón que se apaga suelta el cursor, y quien usa el teclado se queda fuera de donde iba. Al
 * terminar de trabajar se lo regresamos, si nadie lo llevó a otra parte.
 */
function useKeepFocus(busy: boolean | undefined) {
  const button = useRef<HTMLButtonElement>(null);
  const had = useRef(false);
  const working = useRef(false);
  // Se anota antes de apagarlo: hay navegadores que sueltan el cursor en ese mismo instante.
  if (busy && !working.current && button.current) {
    had.current = document.activeElement === button.current;
  }
  useLayoutEffect(() => {
    working.current = busy === true;
    if (!busy && had.current) {
      had.current = false;
      if (document.activeElement === document.body) {
        button.current?.focus({ preventScroll: true });
      }
    }
  }, [busy]);
  return button;
}

export function Button({
  variant = "secondary",
  size = "md",
  icon: Icon,
  iconEnd: IconEnd,
  wide,
  busy,
  href,
  target,
  replace,
  keepScroll,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  const button = useKeepFocus(busy);
  const look = cx(styles.button, styles[variant], size !== "md" && styles[size], wide && styles.wide, className);
  const inside = (
    <>
      {busy ? <LoaderCircle className={styles.spin} aria-hidden /> : Icon ? <Icon aria-hidden /> : null}
      <span>{children}</span>
      {IconEnd && !busy ? <IconEnd aria-hidden /> : null}
    </>
  );
  if (href !== undefined && !disabled) {
    return (
      <Link
        href={href}
        className={look}
        {...(wide ? {} : { "data-snug": "" })}
        {...(target ? { target } : {})}
        {...(replace ? { replace } : {})}
        {...(keepScroll ? { keepScroll } : {})}
        {...(rest.onClick ? { onClick: rest.onClick as never } : {})}
        {...(rest["aria-label"] ? { "aria-label": rest["aria-label"] } : {})}
      >
        {inside}
      </Link>
    );
  }
  return (
    <button {...rest} ref={button} {...(wide ? {} : { "data-snug": "" })} type={type} className={look} disabled={disabled || busy} aria-busy={busy || undefined}>
      {inside}
    </button>
  );
}

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon: LucideIcon;
  /** Qué hace. Se lee en voz alta y sale al dejar el cursor encima. */
  label: string;
  boxed?: boolean | undefined;
  /** Encendido. */
  on?: boolean | undefined;
  busy?: boolean | undefined;
  href?: string | undefined;
  children?: ReactNode;
};

export function IconButton({ icon: Icon, label, boxed, on, busy, href, className, children, disabled, ...rest }: IconButtonProps) {
  const button = useKeepFocus(busy);
  const look = cx(styles.icon, boxed && styles.boxed, on && styles.on, className);
  if (href !== undefined && !disabled) {
    return (
      <Link href={href} className={look} aria-label={label} title={label}>
        <Icon aria-hidden />
        {children}
      </Link>
    );
  }
  return (
    <button type="button" {...rest} ref={button} className={look} aria-label={label} title={label} disabled={disabled || busy}>
      {busy ? <LoaderCircle className={styles.spin} aria-hidden /> : <Icon aria-hidden />}
      {children}
    </button>
  );
}

/** Botones que van juntos. `stack`: en el teléfono, uno debajo del otro. */
export function Buttons({ children, end, stack }: { children: ReactNode; end?: boolean; stack?: boolean }) {
  return <div className={cx(styles.row, end && styles.end, stack && styles.stack)}>{children}</div>;
}
