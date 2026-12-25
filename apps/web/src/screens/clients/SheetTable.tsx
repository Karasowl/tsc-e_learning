"use client";

/** Las tablas de la hoja del reporte: renglones en una hoja ancha y fichas en una angosta. */
import { useState, type ReactNode } from "react";
import { cx } from "@/ui";
import styles from "./report-sheet.module.css";

type Column<Row> = {
  title: string;
  right?: boolean;
  /** Un dato corto, que nunca se parte: folio, fecha o calificación. */
  tight?: boolean;
  /** Ocupa todo el ancho de la ficha, para lo que suele ser largo. */
  full?: boolean;
  cell: (row: Row) => ReactNode;
};

/** Con más de quince renglones, en pantalla solo salen diez: si no, nadie llega a lo que sigue. */
const LONG = 15;
const SHORT = 10;

/** En una hoja angosta cada renglón se acomoda como ficha: por eso los papeles de la tabla van escritos. */
export function SheetTable<Row>({ label, rows, columns }: { label: string; rows: Row[]; columns: Array<Column<Row> | false> }) {
  const [whole, setWhole] = useState(false);
  const long = rows.length > LONG;
  const shown = columns.filter((column) => column !== false);
  return (
    <>
      <table role="table" aria-label={label} data-columns={shown.length}>
        <thead role="rowgroup">
          <tr role="row">
            {shown.map((column) => (
              <th key={column.title} role="columnheader" className={cx(column.right && styles.right, column.tight && styles.tight)}>
                {column.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.slice(0, long && !whole ? SHORT : undefined).map((row, index) => (
            <tr key={index} role="row">
              {shown.map((column) => {
                const content = column.cell(row);
                return (
                  <td
                    key={column.title}
                    role="cell"
                    data-title={column.title}
                    className={cx(
                      column.right && styles.right,
                      column.tight && styles.tight,
                      column.full && styles.full,
                      content === null && styles.empty
                    )}
                  >
                    <span>{content}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {long ? (
        <p className={styles.long}>
          <button type="button" aria-expanded={whole} onClick={() => setWhole(!whole)}>
            {whole ? "Ver menos" : `Ver la lista completa (${rows.length})`}
          </button>
          {whole ? null : <small>En el archivo sale completa.</small>}
        </p>
      ) : null}
    </>
  );
}
