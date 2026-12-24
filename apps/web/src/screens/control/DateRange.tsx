"use client";

/** De qué fechas es una lista: un atajo, u otras escritas a mano. En la dirección van como "2026-11-03". */
import { useEffect, useState } from "react";
import { dateShort, dayKey, fromDayField, toDayField } from "@/lib/format";
import { cx, DateField, SelectField } from "@/ui";
import { PERIODS, periodDates, periodLabel } from "../clients/words";
import styles from "./control.module.css";

export type Range = { from: string; to: string };
export type Preset = Range & { label: string };

const OTHER = "otras";
/** A medio escribir, el año va en 0002 y todavía no es una fecha. */
const isWritten = (day: string) => day === "" || day >= "2000";
const isUpsideDown = ({ from, to }: Range) => from !== "" && to !== "" && to < from;
const isSame = (a: Range, b: Range) => a.from === b.from && a.to === b.to;

/** Hace tantos días. Cero es hoy. */
export const dayBefore = (days: number) => dayKey(new Date(Date.now() - days * 86_400_000));

/** Los mismos atajos que tiene el reporte a un cliente. */
export const monthPresets = (): Preset[] =>
  PERIODS.flatMap(({ value, label }) => {
    if (value === "otro") {
      return [];
    }
    const { from, to } = periodDates(value);
    return [{ label, from: dayKey(from), to: dayKey(to) }];
  });

/** "Del 1 al 30 de noviembre de 2026", para la ficha del filtro. */
export function rangeText({ from, to }: Range): string {
  const [first, last] = [fromDayField(from), fromDayField(to, "end")];
  if (first && last) {
    return periodLabel(first, last);
  }
  return first ? `Desde el ${dateShort(first)}` : last ? `Hasta el ${dateShort(last)}` : "Fechas";
}

/** Va dentro de `<Filters>`. Mientras la fecha esté a medias o al revés, la lista no se mueve. */
export function DateRange({ value: { from, to }, presets, onChange }: { value: Range; presets: Preset[]; onChange: (range: Range) => void }) {
  /** Lo que se está escribiendo. Null mientras baste con un atajo. */
  const [draft, setDraft] = useState<Range | null>(null);
  // Las fechas también se quitan desde su ficha o con "Quitar filtros".
  useEffect(() => setDraft((mine) => (mine && isSame(mine, { from, to }) ? mine : null)), [from, to]);

  const preset = presets.find((item) => isSame(item, { from, to }));
  const picked = draft ? OTHER : from || to ? (preset?.label ?? OTHER) : "";
  const shown = draft ?? { from, to };
  const write = (patch: Partial<Range>) => {
    const next = { ...shown, ...patch };
    setDraft(next);
    if (isWritten(next.from) && isWritten(next.to) && !isUpsideDown(next)) {
      onChange(next);
    }
  };
  const today = new Date().toISOString();
  return (
    <>
      <SelectField
        hideLabel
        label="Fechas"
        empty="Cualquier fecha"
        value={picked}
        options={[...presets.map(({ label }) => ({ value: label, label })), { value: OTHER, label: "Otras fechas" }]}
        onChange={(next) => {
          setDraft(next === OTHER ? { from, to } : null);
          if (next !== OTHER) {
            const { from: first = "", to: last = "" } = presets.find((item) => item.label === next) ?? {};
            onChange({ from: first, to: last });
          }
        }}
      />
      {picked === OTHER ? (
        <>
          <DateField className={cx(styles.date)} label="Desde" value={fromDayField(shown.from)} onChange={(day) => write({ from: toDayField(day) })} max={today} />
          <DateField
            className={cx(styles.date)}
            label="Hasta"
            edge="end"
            value={fromDayField(shown.to, "end")}
            onChange={(day) => write({ to: toDayField(day) })}
            max={today}
            error={isUpsideDown(shown) ? "Tiene que ir después de la primera." : undefined}
          />
        </>
      ) : null}
    </>
  );
}
