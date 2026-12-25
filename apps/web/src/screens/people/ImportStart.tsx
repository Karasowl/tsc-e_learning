"use client";

/** Primer paso: pegar los renglones de Excel o abrir un CSV. */
import { useMemo, useState } from "react";
import { Download, FileSpreadsheet, ListChecks } from "lucide-react";
import { saveFile, type ApiProblem } from "@/lib/api";
import { plural } from "@/lib/format";
import { ACCEPT, Button, Callout, Card, FileDrop, Problem, Soft, Split, Stack, Strong, TextArea } from "@/ui";
import { toCsv } from "./csv";
import { COLUMN_KINDS, readFile, readTable } from "./import-reader";
import styles from "./import.module.css";

/** Lo que recibe la API de una vez. */
const MAX_ROWS = 500;

export function ImportStart({
  text,
  onText,
  onRead,
  busy,
  problem
}: {
  text: string;
  onText: (text: string) => void;
  onRead: (source: string) => void;
  busy: boolean;
  problem: ApiProblem | null;
}) {
  const [wrong, setWrong] = useState<string | null>(null);
  const count = useMemo(() => readTable(text).rows.length, [text]);

  const start = (source: string) => {
    const people = readTable(source).rows.length;
    const reason =
      people === 0
        ? "Ahí no viene ninguna persona. Copia también los renglones, no solo los títulos."
        : people > MAX_ROWS
          ? `Vienen ${people} renglones. Súbelos en partes de ${MAX_ROWS} o menos.`
          : null;
    setWrong(reason);
    if (!reason) {
      onRead(source);
    }
  };
  const open = async (file: File | undefined) => {
    try {
      const source = file ? await readFile(file) : "";
      onText(source);
      start(source);
    } catch (error) {
      setWrong(error instanceof Error ? error.message : "No se pudo leer ese archivo.");
    }
  };

  return (
    <Split
      side={
        <Card tone="sunken">
          <Stack gap={4}>
            <Strong>Qué puede traer tu lista</Strong>
            <ul className={styles.guide}>
              <li>
                <Strong>Nombre completo.</Strong> También sirve con los apellidos en otra columna.
              </li>
              <li>
                <Strong>Celular, número de empleado o correo.</Strong> Con uno basta para que pueda entrar.
              </li>
              <li>
                <Strong>Servicio, puesto y fecha de ingreso,</Strong> si los tienes.
              </li>
            </ul>
            <Soft small>
              Las columnas pueden venir en cualquier orden, y las demás no se toman en cuenta. Si alguien ya tiene cuenta, se ponen al día sus
              datos y no se le hace otra.
            </Soft>
            <Button
              size="sm"
              icon={Download}
              onClick={() =>
                saveFile({
                  blob: toCsv([COLUMN_KINDS.filter((kind) => kind.value !== "lastName").map((kind) => kind.label)]),
                  name: "lista-de-colaboradores.csv"
                })
              }
            >
              Descargar formato vacío
            </Button>
          </Stack>
        </Card>
      }
    >
      <Stack gap={5}>
        <TextArea
          label="Pega aquí tu lista"
          hint="En Excel escoge los renglones junto con sus títulos, cópialos y pégalos aquí."
          className={styles.paste ?? ""}
          rows={9}
          maxLength={400_000}
          value={text}
          onChange={(next) => {
            onText(next);
            setWrong(null);
          }}
        />
        {wrong ? (
          <div role="alert">
            <Callout tone="bad">{wrong}</Callout>
          </div>
        ) : null}
        <Problem of={problem} />
        <Button variant="primary" size="lg" wide icon={ListChecks} busy={busy} disabled={count === 0} onClick={() => start(text)}>
          {count > 0 ? `Revisar ${plural(count, "persona", "personas")}` : "Revisar la lista"}
        </Button>
        <FileDrop
          hint="¿La tienes en un archivo CSV? Escógelo o suéltalo aquí."
          accept={ACCEPT.sheet}
          icon={FileSpreadsheet}
          busy={busy}
          onFiles={([file]) => void open(file)}
        >
          Escoger archivo
        </FileDrop>
      </Stack>
    </Split>
  );
}
