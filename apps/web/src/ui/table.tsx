"use client";

import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, SlidersHorizontal, X } from "lucide-react";
import type { Page } from "@/lib/contract";
import { plural } from "@/lib/format";
import { Link, navigate } from "@/lib/router";
import { Button, IconButton } from "./button";
import { cx } from "./cx";
import { Dialog } from "./dialog";
import { SearchField } from "./fields";
import styles from "./table.module.css";

export type Column<T> = {
  key: string;
  title: string;
  cell: (row: T) => ReactNode;
  /** Lo que identifica el renglón: va hasta arriba en el teléfono. Una por tabla. */
  main?: boolean;
  /** Números y fechas, a la derecha en pantallas anchas. */
  right?: boolean;
  /** En el teléfono ocupa todo lo ancho. */
  full?: boolean;
  /** En el teléfono sale sin su título (una etiqueta de estado se explica sola). */
  bare?: boolean;
};

/**
 * Tabla que en el teléfono se vuelve tarjetas.
 *
 *   <DataTable label="Personas" rows={page.items} rowKey={(row) => row.id} href={(row) => `/gestion/personas/${row.id}`}
 *     columns={[
 *       { key: "name", title: "Persona", main: true, cell: (row) => <PersonLine person={row} /> },
 *       { key: "status", title: "Estado", cell: (row) => <TrainingPill of={row.status} /> }
 *     ]} />
 */
export function DataTable<T>({
  label,
  rows,
  rowKey,
  columns,
  href,
  onOpen,
  selected,
  onSelect,
  canSelect,
  menu,
  actions
}: {
  label: string;
  rows: readonly T[];
  rowKey: (row: T) => string;
  columns: ReadonlyArray<Column<T>>;
  /** Todo el renglón abre esta pantalla. */
  href?: (row: T) => string | null;
  /** O corre esto, para lo que se abre en una ventana. */
  onOpen?: (row: T) => void;
  selected?: ReadonlySet<string>;
  onSelect?: (next: Set<string>) => void;
  canSelect?: (row: T) => boolean;
  /** Un <Menu> al final del renglón. */
  menu?: (row: T) => ReactNode;
  /** Botones al final del renglón. En el teléfono van abajo de la tarjeta. */
  actions?: (row: T) => ReactNode;
}) {
  const picks = onSelect && selected ? { selected, onSelect } : null;
  const selectable = picks ? rows.filter((row) => canSelect?.(row) ?? true).map(rowKey) : [];
  const allPicked = selectable.length > 0 && selectable.every((id) => picks?.selected.has(id));
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(picks?.selected);
    for (const id of ids) {
      if (on) {
        next.add(id);
      } else {
        next.delete(id);
      }
    }
    picks?.onSelect(next);
  };
  return (
    <div className={styles.wrap}>
      <div className={styles.frame}>
        {/* Al acomodarse como tarjetas el navegador deja de tratarla como tabla: los papeles van escritos. */}
        <table className={styles.table} role="table" aria-label={label}>
          <thead role="rowgroup">
            <tr role="row">
              {picks ? (
                <th role="columnheader" className={styles.pick}>
                  <label className={styles.box}>
                    <input
                      type="checkbox"
                      aria-label="Seleccionar todo lo de esta página"
                      checked={allPicked}
                      disabled={selectable.length === 0}
                      onChange={(event) => toggle(selectable, event.target.checked)}
                    />
                  </label>
                </th>
              ) : null}
              {columns.map((column) => (
                <th key={column.key} role="columnheader" className={cx(column.right && styles.right)}>
                  {column.title}
                </th>
              ))}
              {actions || menu ? (
                <th role="columnheader">
                  <span className="sr-only">Acciones</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((row) => {
              const id = rowKey(row);
              const target = href?.(row) ?? null;
              const open = target ? () => void navigate(target) : onOpen ? () => onOpen(row) : null;
              const picked = picks?.selected.has(id) ?? false;
              return (
                <tr
                  key={id}
                  role="row"
                  className={cx(open && styles.clickable, picked && styles.picked)}
                  {...(open
                    ? {
                        onClick: (event: MouseEvent) => {
                          const inner = (event.target as HTMLElement).closest("a, button, input, label, select, [role=menu]");
                          if (!inner && !window.getSelection()?.toString()) {
                            open();
                          }
                        }
                      }
                    : {})}
                >
                  {picks ? (
                    <td role="cell" className={styles.pick}>
                      {(canSelect?.(row) ?? true) ? (
                        <label className={styles.box}>
                          <input
                            type="checkbox"
                            aria-label="Seleccionar"
                            checked={picked}
                            onChange={(event) => toggle([id], event.target.checked)}
                          />
                        </label>
                      ) : null}
                    </td>
                  ) : null}
                  {columns.map((column) => {
                    const content = column.cell(row);
                    const nothing = content === null || content === undefined || content === "";
                    return (
                      <td
                        key={column.key}
                        role="cell"
                        data-title={column.title}
                        className={cx(
                          column.main && styles.main,
                          column.right && styles.right,
                          column.full && styles.full,
                          column.bare && styles.bare,
                          nothing && styles.empty
                        )}
                      >
                        {column.main && target ? (
                          <Link href={target}>{content}</Link>
                        ) : column.main && onOpen ? (
                          <button type="button" onClick={() => onOpen(row)}>
                            {content}
                          </button>
                        ) : (
                          content
                        )}
                      </td>
                    );
                  })}
                  {menu ? (
                    <td role="cell" className={styles.menu}>
                      {menu(row)}
                    </td>
                  ) : actions ? (
                    <td role="cell" className={styles.actions}>
                      {actions(row)}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** "1 a 30 de 92" con sus botones. No sale si todo cabe en una página. */
export function Pager({ of, onPage, noun = ["resultado", "resultados"] }: { of: Page<unknown>; onPage: (page: number) => void; noun?: [string, string] }) {
  const pages = Math.max(1, Math.ceil(of.total / of.pageSize));
  // Un cambio en varios puede dejar vacía la última página: se regresa a la última que sí tiene algo.
  const beyond = of.total > 0 && of.page > pages;
  useEffect(() => {
    if (beyond) {
      onPage(pages);
    }
  }, [beyond, pages, onPage]);
  if (of.total === 0) {
    return null;
  }
  const from = (of.page - 1) * of.pageSize + 1;
  const go = (page: number) => {
    onPage(page);
    window.scrollTo({ top: 0 });
  };
  return (
    <nav className={styles.pager} aria-label="Páginas">
      <span className="nums">
        {pages === 1 ? plural(of.total, ...noun) : `${from} a ${Math.min(of.total, from + of.pageSize - 1)} de ${plural(of.total, ...noun)}`}
      </span>
      {pages > 1 ? (
        <div>
          <IconButton boxed icon={ChevronLeft} label="Página anterior" disabled={of.page <= 1} onClick={() => go(of.page - 1)} />
          <span className="nums">
            {of.page} de {pages}
          </span>
          <IconButton boxed icon={ChevronRight} label="Página siguiente" disabled={of.page >= pages} onClick={() => go(of.page + 1)} />
        </div>
      ) : null}
    </nav>
  );
}

/** Barra que sale al escoger renglones, con lo que se les puede hacer a todos. */
export function BulkBar({
  count,
  noun = ["seleccionada", "seleccionadas"],
  onClear,
  children
}: {
  count: number;
  noun?: [string, string];
  onClear: () => void;
  children: ReactNode;
}) {
  return count > 0 ? (
    <div className={styles.bulk} role="region" aria-label="Acciones para lo seleccionado" data-pinned>
      <strong>{plural(count, ...noun)}</strong>
      {children}
      <IconButton icon={X} label="Quitar selección" onClick={onClear} />
    </div>
  ) : null;
}

/**
 * Buscador y filtros. En el teléfono los filtros abren en una ventana, con la cuenta de
 * cuántos hay puestos.
 *
 *   <Filters search={{ value: query.search, onChange: (search) => setQuery({ search }), label: "Buscar persona" }}
 *     active={[query.status, query.serviceId].filter(Boolean).length} onClear={() => setQuery({ status: "", serviceId: "" })}>
 *     <SelectField hideLabel label="Estado" ... />
 *   </Filters>
 */
export function Filters({
  search,
  active = 0,
  onClear,
  children
}: {
  search?: { value: string; onChange: (value: string) => void; label: string; placeholder?: string };
  active?: number;
  onClear?: () => void;
  /** Campos con hideLabel. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.filters}>
      <div className={cx(styles.filterRow, !search && styles.alone)}>
        {search ? <SearchField {...search} /> : null}
        {children ? (
          <span className={styles.toggle}>
            <Button icon={SlidersHorizontal} onClick={() => setOpen(true)} aria-label={active ? `Filtros, ${active} puestos` : "Filtros"}>
              {active ? `Filtros (${active})` : "Filtros"}
            </Button>
          </span>
        ) : null}
      </div>
      {children ? <div className={styles.inline}>{children}</div> : null}
      {active > 0 && onClear ? (
        <Button variant="quiet" size="sm" icon={X} onClick={onClear}>
          Quitar filtros
        </Button>
      ) : null}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Filtros"
        footer={
          <Button variant="primary" onClick={() => setOpen(false)}>
            Ver resultados
          </Button>
        }
      >
        <div className={styles.sheet}>{children}</div>
      </Dialog>
    </div>
  );
}
