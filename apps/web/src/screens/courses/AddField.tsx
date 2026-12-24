"use client";

/** Agregar algo escribiendo su nombre y Enter, uno tras otro: el campo se vacía en el momento y los que faltan esperan a la vista. */
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button, TextField } from "@/ui";
import type { Names } from "./course-names";
import { TITLE_MAX } from "./course-words";
import styles from "./course-structure.module.css";

export function AddField({
  id,
  label,
  short,
  action,
  line,
  onAdd
}: {
  id?: string | undefined;
  label: string;
  /** Lo que se lee dentro del campo: en el teléfono no cabe más. */
  short: string;
  action: string;
  line: ReturnType<Names["at"]>;
  onAdd: (title: string) => Promise<unknown>;
}) {
  const [text, setText] = useState("");
  const { titles, failed, add, drop } = line;
  const title = text.trim();
  return (
    <div id={id} className={styles.add}>
      {titles.length > 0 ? (
        <div className={styles.waiting}>
          <ul aria-label="Por guardarse">
            {titles.map((name, index) => (
              <li key={index}>
                {name} <small>{failed ? "Sin guardar" : "Guardando…"}</small>
              </li>
            ))}
          </ul>
          {failed ? (
            <Button size="sm" variant="quiet" onClick={drop}>
              Descartar
            </Button>
          ) : null}
        </div>
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (title) {
            setText("");
            add(title, onAdd);
          }
        }}
      >
        <TextField hideLabel label={label} placeholder={short} value={text} onChange={setText} maxLength={TITLE_MAX} autoCapitalize="sentences" />
        <Button type="submit" icon={Plus} disabled={!title} aria-label={action}>
          Agregar
        </Button>
      </form>
    </div>
  );
}
