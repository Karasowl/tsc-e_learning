"use client";

/** Qué trae cada columna de la lista. Sale solo si no se reconoció el nombre, o si se quiere cambiar. */
import { useState } from "react";
import type { ApiProblem } from "@/lib/api";
import { Button, Callout, Dialog, Problem, SelectField, Stack } from "@/ui";
import type { Draft } from "./import-draft";
import { COLUMN_KINDS, valuesOf, type ColumnKind, type Columns } from "./import-reader";
import styles from "./import.module.css";

export function ImportColumns({
  draft: { table, columns: before },
  busy,
  problem,
  onClose,
  onSave
}: {
  draft: Draft;
  busy: boolean;
  problem: ApiProblem | null;
  onClose: () => void;
  onSave: (columns: Columns) => void;
}) {
  const [columns, setColumns] = useState(before);
  const [missing, setMissing] = useState(false);
  const named = columns.includes("name");
  // Un dato sale de una sola columna: al escogerlo en otra, la de antes se queda sin usar. Los apellidos pueden ser dos.
  const choose = (at: number, kind: ColumnKind | "") =>
    setColumns(columns.map((own, index) => (index === at ? kind || null : own === kind && kind !== "lastName" ? null : own)));
  return (
    <Dialog
      open
      size="large"
      title="¿Qué trae cada columna?"
      lead={before.includes("name") ? "Lo que ya corregiste a mano se queda como está." : "Dinos cuál trae el nombre, para saber quién es cada quien."}
      dirty={columns !== before}
      onClose={onClose}
      onSubmit={() => (named ? onSave(columns) : setMissing(true))}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={busy}>
            Usar estas columnas
          </Button>
        </>
      }
    >
      <Stack gap={4}>
        {missing && !named ? (
          <div role="alert">
            <Callout tone="bad">Falta decir en cuál viene el nombre.</Callout>
          </div>
        ) : null}
        <ul className={styles.columns}>
          {columns.map((kind, index) => {
            const values = valuesOf(table, index);
            const title = table.head?.[index] || `Columna ${index + 1}`;
            return values.length > 0 ? (
              <li key={index}>
                <div>
                  <strong>{title}</strong>
                  <small>{values.slice(0, 3).join(", ")}</small>
                </div>
                <SelectField hideLabel label={`Qué trae ${title}`} empty="No se usa" options={COLUMN_KINDS} value={kind ?? ""} onChange={(next) => choose(index, next)} />
              </li>
            ) : null;
          })}
        </ul>
        <Problem of={problem} />
      </Stack>
    </Dialog>
  );
}
