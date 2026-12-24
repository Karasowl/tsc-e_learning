"use client";

/**
 * Lo que rodea a cada pantalla según de quién es: Mi capacitación, Gestión, o antes de entrar.
 * Las medidas de sus barras fijas están en globals.css, por data-shell.
 */
import { useLayoutEffect, type ReactNode } from "react";
import { ArrowLeftRight, ChevronDown } from "lucide-react";
import type { Me } from "@/lib/contract";
import { Link, usePlace } from "@/lib/router";
import { isAdmin, isStaff, isSuperAdmin } from "@/lib/session";
import { Button } from "@/ui/button";
import { cx } from "@/ui/cx";
import { Menu } from "@/ui/menu";
import { AccountMenu, useAccountItems } from "./account";
import { BottomBar, Main, NavLink, NoticeBell, SkipLink, Strips } from "./bars";
import { Brand } from "./brand";
import { Finder, FinderField, FinderLens } from "./finder";
import { activeItem, LEARNER_NAV, quickNav, staffNav } from "./nav";
import styles from "./shell.module.css";

/** Le dice a globals.css qué barras fijas hay, para que nada quede debajo de ellas. */
function useBars(name: "learner" | "top" | "side" | "none") {
  useLayoutEffect(() => {
    document.documentElement.dataset.shell = name;
    return () => {
      delete document.documentElement.dataset.shell;
    };
  }, [name]);
}

/** Mi capacitación: barra de abajo en el teléfono, enlaces arriba en pantalla grande. */
export function LearnerShell({ me, children }: { me: Me; children: ReactNode }) {
  useBars("learner");
  const { path } = usePlace();
  const active = activeItem(LEARNER_NAV, path)?.href;
  return (
    <div className={styles.shell}>
      <SkipLink />
      <header className={styles.top}>
        <div className={styles.topRow}>
          <Link href="/inicio" aria-label="Capacita: ir al inicio" className={styles.topBrand}>
            <Brand />
          </Link>
          <nav className={styles.links} aria-label="Principal">
            {LEARNER_NAV.slice(0, 4).map((item) => (
              <NavLink key={item.href} item={item} active={item.href === active} />
            ))}
          </nav>
          {isStaff(me) ? (
            <span className={styles.swap}>
              <Button size="sm" icon={ArrowLeftRight} href="/gestion">
                Gestión
              </Button>
            </span>
          ) : null}
          <NoticeBell me={me} />
          <AccountMenu me={me} side="learner" />
        </div>
      </header>
      <Strips shared />
      <Main>{children}</Main>
      <BottomBar items={LEARNER_NAV} className={styles.learnerBottom} />
    </div>
  );
}

const roleName = (me: Me) => (isSuperAdmin(me) ? "Superadministración" : isAdmin(me) ? "Administración" : "Instructor");

/**
 * Gestión. Administración lleva el menú a la izquierda en la computadora. Quien da
 * capacitación tiene menos apartados y los lleva arriba. En el teléfono los dos usan la
 * barra de abajo.
 */
export function StaffShell({ me, children }: { me: Me; children: ReactNode }) {
  const side = isAdmin(me);
  useBars(side ? "side" : "top");
  const { path } = usePlace();
  const groups = staffNav(me);
  const all = groups.flatMap((group) => group.items);
  const active = activeItem(all, path)?.href;
  const account = useAccountItems(me, "staff");
  const [first, rest] = [all.slice(0, 5), all.slice(5)];
  return (
    <div className={cx(styles.shell, side && styles.withSide)}>
      <SkipLink />
      {side ? (
        <nav className={styles.side} aria-label="Principal">
          <Link href="/gestion" className={styles.sideBrand} aria-label="Capacita: ir al tablero">
            <Brand note={roleName(me)} />
          </Link>
          {groups.map((group) => (
            <div key={group.title ?? "inicio"} className={styles.group}>
              {group.title ? <h2>{group.title}</h2> : null}
              {group.items.map((item) => (
                <NavLink key={item.href} item={item} active={item.href === active} />
              ))}
            </div>
          ))}
          <div className={styles.sideFoot} />
        </nav>
      ) : null}
      <header className={styles.top}>
        <div className={cx(styles.topRow, styles.wideRow)}>
          <Link href="/gestion" aria-label="Capacita: ir al tablero" className={styles.topBrand}>
            <Brand note={roleName(me)} />
          </Link>
          {side ? <FinderField /> : null}
          {side ? null : (
            <nav className={cx(styles.links, styles.staffLinks)} aria-label="Principal">
              {first.map((item) => (
                <NavLink key={item.href} item={item} active={item.href === active} short />
              ))}
              {rest.length > 0 ? (
                <Menu
                  label="Más apartados"
                  items={rest.map((item) => ({ label: item.label, icon: item.icon, href: item.href }))}
                  trigger={(props) => (
                    <button type="button" {...props}>
                      Más
                      <ChevronDown aria-hidden />
                    </button>
                  )}
                />
              ) : null}
            </nav>
          )}
          {me.learns ? (
            <span className={styles.swap}>
              <Button size="sm" icon={ArrowLeftRight} href="/inicio">
                Mi capacitación
              </Button>
            </span>
          ) : null}
          <FinderLens />
          <NoticeBell me={me} />
          <AccountMenu me={me} side="staff" />
        </div>
      </header>
      <div>
        <Strips />
        <Main>{children}</Main>
      </div>
      <Finder me={me} />
      <BottomBar
        items={quickNav(me)}
        groups={groups}
        extra={
          <div>
            <h3>Tu cuenta</h3>
            <ul>
              {account.map((item) =>
                item && item !== "line" ? (
                  <li key={item.label}>
                    {item.href ? (
                      <Link href={item.href}>
                        {item.icon ? <item.icon aria-hidden /> : null}
                        {item.label}
                      </Link>
                    ) : (
                      <button type="button" onClick={item.onSelect}>
                        {item.icon ? <item.icon aria-hidden /> : null}
                        {item.label}
                      </button>
                    )}
                  </li>
                ) : null
              )}
            </ul>
          </div>
        }
      />
    </div>
  );
}

/** Entrar, recuperar, activar y comprobar una constancia. */
export function PublicShell({ children }: { children: ReactNode }) {
  useBars("none");
  return (
    <div className={styles.public}>
      <header>
        <Link href="/" aria-label="Capacita: ir a la entrada" className={styles.topBrand}>
          <Brand />
        </Link>
      </header>
      <Main className={styles.publicMain}>{children}</Main>
      <footer className={styles.publicFoot}>TSC Private Security Consulting</footer>
    </div>
  );
}

/** Sin nada alrededor: la pantalla trae su propio encabezado. */
export function FocusShell({ children }: { children: ReactNode }) {
  useBars("none");
  return <Main className="">{children}</Main>;
}

/** Mientras abre. También es lo que llega dibujado desde el servidor. */
export const Splash = () => (
  <div className={styles.splash}>
    <Brand tall note="TSC Private Security Consulting" />
    <div className={styles.loading} role="progressbar" aria-label="Abriendo" />
    <p className={styles.slow}>
      Está tardando más de lo normal. Revisa tu señal. Si sigue igual, actualiza tu navegador.
      <br />
      <a href="/">Volver a intentar</a>
    </p>
  </div>
);
