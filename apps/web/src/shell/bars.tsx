"use client";

/** Lo que comparten los armazones: campana, enlaces del menú y franjas de aviso. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, CloudOff, Ellipsis, ImageOff, RefreshCw, Smartphone } from "lucide-react";
import type { Me } from "@/lib/contract";
import { useOnline } from "@/lib/connection";
import { plural } from "@/lib/format";
import { usePendingLessons } from "@/lib/outbox";
import { dropPhoto, useHeldPhotoCount, useRefusedPhotos } from "@/lib/evidence";
import { usePendingMarkCount } from "@/lib/roll-call";
import { Link, useNavigating, usePlace } from "@/lib/router";
import { isSharedPhone } from "@/lib/session";
import { applyUpdate, useUpdateReady } from "@/lib/worker";
import { IconButton } from "@/ui/button";
import { cx } from "@/ui/cx";
import { confirmAction, Dialog } from "@/ui/dialog";
import { logOut, unsent } from "./account";
import { activeItem, type NavGroup, type NavItem } from "./nav";
import styles from "./shell.module.css";

/** El contenido de la pantalla. Al cambiar de dirección toma el foco, para quien usa lector. */
export function Main({ children, className }: { children: ReactNode; className?: string | undefined }) {
  const main = useRef<HTMLElement>(null);
  const { path } = usePlace();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
    } else {
      main.current?.focus({ preventScroll: true });
    }
  }, [path]);
  return (
    <main ref={main} id="contenido" tabIndex={-1} className={className ?? styles.main}>
      {children}
    </main>
  );
}

export const SkipLink = () => (
  <a
    href="#contenido"
    className={styles.skip}
    onClick={(event) => {
      event.preventDefault();
      document.getElementById("contenido")?.focus();
    }}
  >
    Ir al contenido
  </a>
);

export function NoticeBell({ me }: { me: Me }) {
  const { path } = usePlace();
  const count = me.unreadNotices;
  return (
    <IconButton
      icon={Bell}
      href="/avisos"
      on={path === "/avisos"}
      label={count > 0 ? `Avisos: ${plural(count, "sin leer", "sin leer")}` : "Avisos"}
    >
      {count > 0 ? <span className={styles.count}>{count > 99 ? "99+" : count}</span> : null}
    </IconButton>
  );
}

export function NavLink({ item, active, short }: { item: NavItem; active: boolean; short?: boolean }) {
  const { icon: Icon, href, label } = item;
  return (
    <Link href={href} {...(active ? { "aria-current": "page" as const } : {})}>
      <Icon aria-hidden />
      <span>{short ? (item.short ?? label) : label}</span>
    </Link>
  );
}

/** Barra de abajo. Con `groups` lleva además el botón Más, con todo lo que no cupo. */
export function BottomBar({ items, groups, extra, className }: { items: NavItem[]; groups?: NavGroup[]; extra?: ReactNode; className?: string | undefined }) {
  const { path } = usePlace();
  const [open, setOpen] = useState(false);
  const all = groups?.flatMap((group) => group.items) ?? items;
  const active = activeItem(all, path);
  const hidden = active !== undefined && !items.some((item) => item.href === active.href);
  useEffect(() => setOpen(false), [path]);
  return (
    <>
      <nav className={cx(styles.bottom, className)} aria-label="Principal">
        {items.map((item) => (
          <NavLink key={item.href} item={item} active={item.href === active?.href} short />
        ))}
        {groups ? (
          <button type="button" aria-expanded={open} {...(hidden ? { "aria-current": "true" as const } : {})} onClick={() => setOpen(true)}>
            <Ellipsis aria-hidden />
            <span>Más</span>
          </button>
        ) : null}
      </nav>
      <Dialog open={open} onClose={() => setOpen(false)} title="Todo lo de Gestión">
        <div className={styles.more}>
          {groups?.map((group) => (
            <div key={group.title ?? "inicio"}>
              {group.title ? <h3>{group.title}</h3> : null}
              <ul>
                {group.items.map((item) => (
                  <li key={item.href}>
                    <NavLink item={item} active={item.href === active?.href} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {extra}
        </div>
      </Dialog>
    </>
  );
}

/** Una foto en sitio que no se aceptó. Sale en todas las pantallas: puede que esa capacitación ya no le toque y no la pueda abrir. */
function RefusedPhotos() {
  const { path } = usePlace();
  const discard = async (sessionId: string, title: string) => {
    const sure = await confirmAction({
      title: `¿Descartar la foto de ${title}?`,
      body: "Se borra de este teléfono y ya no se manda.",
      confirm: "Descartar",
      danger: true
    });
    if (sure) {
      await dropPhoto(sessionId);
    }
  };
  return useRefusedPhotos().map(({ sessionId, title, problem }) => {
    const href = `/gestion/sesiones/${sessionId}`;
    return path === href ? null : (
      <div key={sessionId} className={cx(styles.strip, styles.refused)} role="alert">
        <ImageOff aria-hidden />
        <span>
          No se mandó la foto de {title}. {problem}
        </span>
        <Link href={href}>Revisar</Link>
        <button type="button" onClick={() => void discard(sessionId, title)}>
          Descartar
        </button>
      </div>
    );
  });
}

/** Lo que la persona necesita saber esté donde esté. */
export function Strips({ shared }: { shared?: boolean }) {
  const online = useOnline();
  const update = useUpdateReady();
  const waiting = unsent(usePendingLessons().length, usePendingMarkCount(), useHeldPhotoCount());
  const travelling = useNavigating();
  return (
    <>
      {travelling ? <div className={styles.travelling} role="progressbar" aria-label="Abriendo" /> : null}
      {online ? null : (
        <div className={cx(styles.strip, styles.offline)} role="status">
          <CloudOff aria-hidden />
          <span>
            Sin conexión. {waiting ? `${waiting} por mandar en cuanto vuelva.` : "Puedes ver lo que ya habías abierto."}
          </span>
        </div>
      )}
      <RefusedPhotos />
      {update ? (
        <div className={cx(styles.strip, styles.fresh)} role="status">
          <RefreshCw aria-hidden />
          <span>Hay una versión nueva de la app.</span>
          <button type="button" onClick={applyUpdate}>
            Actualizar
          </button>
        </div>
      ) : null}
      {shared && isSharedPhone() ? (
        <div className={cx(styles.strip, styles.sharedPhone)}>
          <Smartphone aria-hidden />
          <span>Teléfono compartido. Cuando termines, sal de tu cuenta.</span>
          <button type="button" onClick={() => void logOut()}>
            Salir
          </button>
        </div>
      ) : null}
    </>
  );
}
