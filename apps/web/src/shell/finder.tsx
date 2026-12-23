"use client";

/** Buscar una persona, un curso, un servicio o un apartado desde cualquier pantalla de Gestión. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, MapPin, Search } from "lucide-react";
import type { CourseOption, Me, PersonOption, ServiceRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { normalize } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { Link, usePlace } from "@/lib/router";
import { can } from "@/lib/session";
import { createStore } from "@/ui/store";
import { IconButton } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/fields";
import { Avatar } from "@/ui/person";
import { staffNav } from "./nav";
import styles from "./shell.module.css";

const opened = createStore(false);

const LABEL = "Buscar persona, curso o servicio";

/** Con forma de campo, para la barra de la computadora. */
export const FinderField = () => (
  <button type="button" className={styles.finder} onClick={() => opened.set(true)}>
    <Search aria-hidden />
    <span>{LABEL}</span>
    <kbd aria-hidden>Ctrl K</kbd>
  </button>
);

/** Una lupa, donde no cabe el campo. */
export const FinderLens = () => <IconButton icon={Search} label={LABEL} className={styles.lens} onClick={() => opened.set(true)} />;

/** La ventana. Va una vez por armazón. Ctrl K la abre. */
export function Finder({ me }: { me: Me }) {
  const open = opened.use();
  const { path } = usePlace();
  useEffect(() => opened.set(false), [path]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        opened.set(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <Dialog open={open} onClose={() => opened.set(false)} title="Buscar">
      <Results me={me} />
    </Dialog>
  );
}

type Found = { id: string; href: string; name: string; detail?: string | null; start: ReactNode };

function Results({ me }: { me: Me }) {
  const [text, setText] = useState("");
  const search = useDebounced(text.trim(), 220);
  const ask = search.length >= 2;
  const list = useRef<HTMLDivElement>(null);
  const people = useApi<PersonOption[]>(ask && can(me, "PEOPLE_VIEW") ? "/people/options" : null, { search, limit: 6 }, { keep: true });
  const courses = useApi<CourseOption[]>(ask ? "/admin/courses/options" : null, { search }, { keep: true });
  const services = useApi<ServiceRow[]>(ask ? "/services" : null, { search }, { keep: true });
  const wanted = normalize(text);
  const groups: Array<[string, Found[]]> = [
    [
      "Apartados",
      staffNav(me)
        .flatMap((group) => group.items)
        .filter((item) => !wanted || normalize(item.label).includes(wanted))
        .slice(0, wanted ? 4 : 6)
        .map((item) => ({ id: item.href, href: item.href, name: item.label, start: <item.icon aria-hidden /> }))
    ],
    [
      "Personas",
      ask
        ? (people.data ?? []).map((person) => ({
            id: person.id,
            href: `/gestion/personas/${person.id}`,
            name: person.name,
            detail: [person.employeeCode, person.serviceName ?? person.jobTitle].filter(Boolean).join(" · "),
            start: <Avatar person={person} size={34} />
          }))
        : []
    ],
    [
      "Cursos",
      ask ? (courses.data ?? []).slice(0, 6).map((course) => ({ id: course.id, href: `/gestion/cursos/${course.id}`, name: course.title, start: <BookOpen aria-hidden /> })) : []
    ],
    [
      "Servicios",
      ask
        ? (services.data ?? []).slice(0, 6).map((service) => ({
            id: service.id,
            href: `/gestion/servicios/${service.id}`,
            name: service.name,
            detail: service.client?.name ?? null,
            start: <MapPin aria-hidden />
          }))
        : []
    ]
  ];
  const total = groups.reduce((sum, [, items]) => sum + items.length, 0);
  const waiting = ask && (people.loading || courses.loading || services.loading || search !== text.trim());

  const move = (step: number) => {
    const all = [...(list.current?.querySelectorAll<HTMLElement>("a") ?? [])];
    const index = all.indexOf(document.activeElement as HTMLElement);
    all[Math.min(all.length - 1, Math.max(0, index + step))]?.focus();
  };
  return (
    <div
      onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          move(event.key === "ArrowDown" ? 1 : -1);
        }
      }}
    >
      <TextField
        label="Persona, curso, servicio o apartado"
        hideLabel
        icon={Search}
        value={text}
        onChange={setText}
        placeholder="Nombre, número de empleado, curso…"
        autoFocus
        onEnter={() => list.current?.querySelector<HTMLElement>("a")?.click()}
      />
      <div ref={list} className={styles.found}>
        {groups.map(([title, items]) =>
          items.length > 0 ? (
            <div key={title}>
              <h3>{title}</h3>
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <Link href={item.href} onClick={() => opened.set(false)}>
                      {item.start}
                      <span>
                        {item.name}
                        {item.detail ? <small>{item.detail}</small> : null}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null
        )}
        {total === 0 ? <p role="status">{waiting ? "Buscando…" : "No encontramos nada con eso."}</p> : null}
      </div>
    </div>
  );
}
