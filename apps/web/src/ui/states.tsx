"use client";

/** Cargando, vacío, falló y avisos dentro de la pantalla. */
import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, CloudOff, Info, Lock, RotateCw, SearchX, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ApiProblem } from "@/lib/api";
import type { Loadable } from "@/lib/data";
import { navigate } from "@/lib/router";
import { Button } from "./button";
import { cx } from "./cx";
import styles from "./states.module.css";

/**
 * Lo que se leyó de la API, con sus otros tres casos resueltos: cargando, falló y vacío.
 *
 *   <Loaded of={people} empty={(page) => page.total === 0 && <Empty title="Nadie con ese filtro" />}>
 *     {(page) => <PeopleTable rows={page.items} />}
 *   </Loaded>
 */
export function Loaded<T>({
  of,
  children,
  empty,
  loading
}: {
  of: Loadable<T>;
  children: (data: T) => ReactNode;
  /** Regresa qué enseñar si no hay nada, o falso si sí hay. */
  empty?: (data: T) => ReactNode | false;
  /** Qué enseñar mientras carga. De costumbre, renglones grises. */
  loading?: ReactNode;
}) {
  if (of.data === undefined) {
    if (of.problem) {
      return <ErrorState problem={of.problem} onRetry={() => void of.reload()} busy={of.refreshing} />;
    }
    return <>{loading ?? <Bones />}</>;
  }
  return (
    <>
      {of.problem ? (
        <p className={styles.stale} role="status">
          <CloudOff aria-hidden />
          {/* Que no hay conexión ya lo dice la franja de arriba. */}
          {of.problem.offline ? "Esto es lo último que se alcanzó a guardar." : "No se pudo actualizar. Esto es lo último que se vio."}
        </p>
      ) : null}
      {empty?.(of.data) || children(of.data)}
    </>
  );
}

/** Mientras llegan otros resultados, lo anterior queda a la vista con menos fuerza. */
export const Refreshing = ({ on, children }: { on: boolean; children: ReactNode }) => (
  <div className={cx(on && styles.fading)} aria-busy={on || undefined}>
    {children}
  </div>
);

export function ErrorState({ problem, onRetry, busy }: { problem: ApiProblem; onRetry?: () => void; busy?: boolean }) {
  const look: [LucideIcon, string] = problem.offline
    ? [CloudOff, "Sin conexión"]
    : problem.status === 404
      ? [SearchX, "No lo encontramos"]
      : problem.status === 403
        ? [Lock, "No tienes acceso"]
        : [CircleAlert, "No se pudo cargar"];
  const [Icon, title] = look;
  // Con un filtro que no existe, pedir lo mismo otra vez falla igual.
  if (problem.status === 400 && location.search) {
    return (
      <Empty icon={SearchX} title="Ese filtro no existe" action={<Button onClick={() => void navigate(location.pathname)}>Quitar filtros</Button>}>
        La dirección que abriste trae un filtro que no reconocemos.
      </Empty>
    );
  }
  return (
    <div className={styles.empty} role="alert">
      <Icon aria-hidden />
      <strong>{title}</strong>
      <p>{problem.message}</p>
      {onRetry && problem.status !== 403 && problem.status !== 404 ? (
        <div className={styles.action}>
          <Button icon={RotateCw} onClick={onRetry} busy={busy ?? false}>
            Reintentar
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Todavía no hay nada. Di qué va a salir aquí y, si se puede, da el botón para empezar. */
export function Empty({
  icon: Icon,
  title,
  children,
  action,
  bare,
  page
}: {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** Sin marco: ya va dentro de una tarjeta. */
  bare?: boolean;
  /** Es todo lo que hay en la página: lleva el título principal. */
  page?: boolean;
}) {
  const Title = page ? "h1" : "strong";
  return (
    <div className={cx(styles.empty, bare && styles.bare)}>
      {Icon ? <Icon aria-hidden /> : null}
      <Title>{title}</Title>
      {children ? <p>{children}</p> : null}
      {action ? <div className={styles.action}>{action}</div> : null}
    </div>
  );
}

const TONE_ICON = { info: Info, ok: CircleCheck, warn: TriangleAlert, bad: CircleAlert };

/** Aviso dentro de la pantalla, que se queda ahí. */
export function Callout({
  tone = "info",
  icon,
  title,
  children,
  action
}: {
  tone?: "info" | "ok" | "warn" | "bad";
  icon?: LucideIcon;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const Icon = icon ?? TONE_ICON[tone];
  return (
    <div className={cx(styles.callout, styles[tone])}>
      <Icon aria-hidden />
      <div className={styles.calloutText}>
        {title ? <strong>{title}</strong> : null}
        {children ? <div>{children}</div> : null}
        {action ? <div className={styles.calloutAction}>{action}</div> : null}
      </div>
    </div>
  );
}

/** Por qué falló lo que se acaba de intentar, junto al botón. */
export function Problem({ of, action }: { of: ApiProblem | null | undefined; action?: ReactNode }) {
  return of ? (
    <div role="alert">
      <Callout tone="bad" {...(of.offline ? { icon: CloudOff } : {})} action={action}>
        {of.message}
      </Callout>
    </div>
  ) : null;
}

/** Renglones grises mientras carga. */
export function Bones({ rows = 4, height = 72 }: { rows?: number; height?: number }) {
  return (
    <div className={styles.bones} role="status" aria-busy="true">
      <span className="sr-only">Cargando</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={styles.bone} style={{ height }} />
      ))}
    </div>
  );
}
