"use client";

/**
 * Escoger personas, cursos o servicios buscando por nombre.
 *
 *   <PeoplePicker label="¿A quién?" value={people} onChange={setPeople} />
 *   <CoursePicker label="Curso" single value={course ? [course] : []} onChange={([next]) => setCourse(next ?? null)} />
 *
 * Siempre reciben y regresan la lista de lo escogido, con su nombre: así se puede enseñar
 * aunque la búsqueda ya vaya en otra cosa.
 */
import { useState, type ReactNode } from "react";
import { Check, Search, X } from "lucide-react";
import type { CourseOption, CourseRef, PersonOption, ServiceRef, ServiceRow } from "@/lib/contract";
import type { Query } from "@/lib/api";
import { useApi } from "@/lib/data";
import { normalize, plural } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { Button, IconButton } from "./button";
import { cx } from "./cx";
import { Field } from "./fields";
import { Avatar } from "./person";
import styles from "./picker.module.css";

type PickerProps<T> = {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  optional?: boolean;
  disabled?: boolean;
  value: readonly T[];
  onChange: (value: T[]) => void;
  /** Solo uno. */
  single?: boolean;
  placeholder?: string;
};

type Row = { id: string };

/** La base de todos. Para una lista distinta, con su propia ruta y su propio renglón. */
export function SearchPicker<T extends Row>({
  label,
  hint,
  error,
  optional,
  disabled,
  value,
  onChange,
  single,
  placeholder = "Buscar",
  path,
  query,
  rows,
  local,
  name,
  detail,
  start,
  blocked,
  nothing = "Nada con ese nombre.",
  noun = ["escogido", "escogidos"]
}: PickerProps<T> & {
  path?: string;
  query?: Query;
  /** La lista completa, si la pantalla ya la tiene: no se pide nada y ahí mismo se ve a quién se escogió. */
  rows?: readonly T[];
  /** La lista llega completa y se filtra aquí. */
  local?: boolean;
  name: (item: T) => string;
  detail?: (item: T) => ReactNode;
  start?: (item: T) => ReactNode;
  /** Por qué no se puede escoger, o null. */
  blocked?: (item: T) => string | null;
  nothing?: string;
  noun?: [string, string];
}) {
  const [text, setText] = useState("");
  const search = useDebounced(text.trim(), 250);
  const found = useApi<T[]>(disabled || rows ? null : (path ?? null), { ...query, ...(local ? {} : { search }) }, { keep: true });
  const all = rows ?? found.data ?? [];
  // Sin señal se busca entre lo que ya había llegado.
  const items = local || rows || found.problem ? all.filter((item) => normalize(name(item)).includes(normalize(text))) : all;
  const chosen = new Set(value.map((item) => item.id));
  const open = items.filter((item) => !blocked?.(item));
  const missing = open.filter((item) => !chosen.has(item.id));
  const one = single ? value[0] : undefined;

  return (
    <Field label={label} hint={hint} error={error} optional={optional ?? false} {...(one ? { group: true } : {})}>
      {(wired) =>
        one ? (
          <div className={styles.chosen}>
            {start?.(one)}
            <span className={styles.name}>
              <strong>{name(one)}</strong>
              {detail ? <small>{detail(one)}</small> : null}
            </span>
            {disabled ? null : <IconButton icon={X} label={`Quitar ${name(one)}`} onClick={() => onChange([])} />}
          </div>
        ) : (
          <div className={styles.picker}>
            <div className={styles.search}>
              <Search aria-hidden />
              <input
                {...wired}
                type="search"
                autoComplete="off"
                enterKeyHint="search"
                placeholder={placeholder}
                disabled={disabled}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    const [first] = missing;
                    if (text.trim() && first) {
                      onChange(single ? [first] : [...value, first]);
                      setText("");
                    }
                  }
                }}
              />
            </div>
            <div className={styles.list} role="group" aria-label="Resultados">
              {items.map((item) => {
                const why = blocked?.(item) ?? null;
                const on = chosen.has(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={styles.option}
                    aria-pressed={on}
                    disabled={disabled || why !== null}
                    onClick={() => onChange(single ? [item] : on ? value.filter((other) => other.id !== item.id) : [...value, item])}
                  >
                    {start?.(item)}
                    <span className={styles.name}>
                      <strong>{name(item)}</strong>
                      {why || detail ? <small>{why ?? detail?.(item)}</small> : null}
                    </span>
                    <span className={cx(styles.box, single && styles.round)} aria-hidden>
                      {on ? <Check /> : null}
                    </span>
                  </button>
                );
              })}
              {items.length === 0 ? (
                <p className={styles.note} role="status">
                  {found.loading ? "Buscando…" : found.problem ? found.problem.message : text ? nothing : "Todavía no hay nada que escoger."}
                </p>
              ) : null}
            </div>
            {!single && !rows && value.length > 0 ? (
              <div className={styles.tags}>
                {value.slice(0, 12).map((item) => (
                  <span key={item.id} className={styles.tag}>
                    <span>{name(item)}</span>
                    <button type="button" aria-label={`Quitar ${name(item)}`} onClick={() => onChange(value.filter((other) => other.id !== item.id))}>
                      <X size={15} aria-hidden />
                    </button>
                  </span>
                ))}
                {value.length > 12 ? <span className={styles.note}>y {value.length - 12} más</span> : null}
              </div>
            ) : null}
            {!single && (value.length > 0 || missing.length > 1) ? (
              <div className={styles.foot}>
                <span aria-live="polite">{value.length > 0 ? plural(value.length, ...noun) : ""}</span>
                <span>
                  {missing.length > 1 ? (
                    <Button variant="quiet" size="sm" onClick={() => onChange([...value, ...missing])}>
                      Escoger los {missing.length} de la lista
                    </Button>
                  ) : null}
                  {value.length > 0 ? (
                    <Button variant="quiet" size="sm" onClick={() => onChange([])}>
                      Quitar todos
                    </Button>
                  ) : null}
                </span>
              </div>
            ) : null}
          </div>
        )
      }
    </Field>
  );
}

/** Personas. `query` recorta la lista: `{ serviceId }`, `{ courseId, exclude: "enrolled" }`, `{ role: "TEACHER" }`. */
export function PeoplePicker({
  query,
  ...props
}: PickerProps<PersonOption> & { query?: Query; blocked?: (person: PersonOption) => string | null }) {
  return (
    <SearchPicker<PersonOption>
      placeholder="Nombre o número"
      noun={["persona", "personas"]}
      {...props}
      path="/people/options"
      query={{ limit: 60, ...query }}
      name={(person) => person.name}
      detail={(person) => [person.employeeCode, person.serviceName ?? person.jobTitle].filter(Boolean).join(" · ")}
      start={(person) => <Avatar person={person} size={36} />}
      nothing="Nadie con ese nombre."
    />
  );
}

/**
 * Cursos publicados. Con `drafts` salen también los que faltan por publicar. Con `give`, todos
 * los que le puede asignar a su gente, aunque los imparta otra persona.
 */
export function CoursePicker({
  drafts,
  give,
  exclude,
  ...props
}: PickerProps<CourseRef> & { drafts?: boolean; give?: boolean; exclude?: readonly string[] }) {
  return (
    <SearchPicker<CourseRef>
      placeholder="Buscar curso"
      noun={["curso", "cursos"]}
      {...props}
      path="/admin/courses/options"
      query={{ published: !drafts, give: give ?? false }}
      name={(course) => course.title}
      detail={(course) =>
        [course.kind === "SITE_ORDERS" ? "Consignas de servicio" : "Curso", (course as CourseOption).status === "DRAFT" ? "borrador" : ""]
          .filter(Boolean)
          .join(" · ")
      }
      blocked={(course) => (exclude?.includes(course.id) ? "Ya está" : null)}
      nothing="Ningún curso con ese nombre."
    />
  );
}

/** Servicios activos. */
export function ServicePicker(props: PickerProps<ServiceRef> & { blocked?: (service: ServiceRef) => string | null }) {
  return (
    <SearchPicker<ServiceRef>
      placeholder="Buscar servicio o cliente"
      noun={["servicio", "servicios"]}
      {...props}
      path="/services"
      query={{ status: "ACTIVE" }}
      local
      name={(service) => service.name}
      detail={(service) => {
        const row = service as ServiceRef & Partial<ServiceRow>;
        return [row.clientName ?? row.client?.name, row.people !== undefined ? plural(row.people, "persona", "personas") : ""].filter(Boolean).join(" · ");
      }}
      nothing="Ningún servicio con ese nombre."
    />
  );
}
