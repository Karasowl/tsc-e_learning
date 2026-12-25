"use client";

/** El semáforo, con los servicios de verdad cambiando de color al mover los números. */
import type { CSSProperties } from "react";
import type { OrgSettings, ServiceRow, TrafficLight } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { percentText, plural } from "@/lib/format";
import { cx, Grid, LIGHT, LightPill, NumberField, Stack, Strong } from "@/ui";
import { SettingDialog } from "./SettingDialog";
import styles from "./settings.module.css";

type Light = OrgSettings["light"];
const SHOWN = 6;

/** Igual que lo calcula la API: se redondea al entero más cercano. */
function lightFor(percent: number, { green, yellow }: Light): TrafficLight {
  const rounded = Math.round(percent);
  return rounded >= green ? "GREEN" : rounded >= yellow ? "YELLOW" : "RED";
}

export function LightSetting({ value, ...props }: { value: Light; onClose: () => void; onSaved: (settings: OrgSettings) => void }) {
  return (
    <SettingDialog
      section="light"
      value={value}
      changes="El color de personas, cursos, servicios y clientes, desde este momento y en todas las pantallas. También en los reportes que hagas desde ahora."
      keeps="Las calificaciones y las acreditaciones: el color no aprueba ni reprueba a nadie. Los reportes que ya hiciste conservan su color."
      {...props}
    >
      {(form, errors) => {
        const { green, yellow } = form.values;
        const next = green !== null && yellow !== null && yellow >= 0 && green <= 100 && yellow < green ? { green, yellow } : null;
        const crossed = green !== null && yellow !== null && yellow >= green;
        return (
          <>
            <p>El color dice cuánta gente ya acreditó lo que tiene asignado.</p>
            <Grid min={200} gap={4}>
              <NumberField label="Verde desde" suffix="%" min={1} max={100} {...form.field("green")} error={errors.green} />
              <NumberField
                label="Amarillo desde"
                suffix="%"
                max={99}
                {...form.field("yellow")}
                error={errors.yellow ?? (crossed ? "El amarillo tiene que empezar antes que el verde." : undefined)}
              />
            </Grid>
            {next ? <Sample now={value} next={next} /> : null}
          </>
        );
      }}
    </SettingDialog>
  );
}

const share = (points: number) => ({ "--share": points }) as CSSProperties;

function Sample({ now, next }: { now: Light; next: Light }) {
  const services = useApi<ServiceRow[]>("/services", { status: "ACTIVE" });
  const rows = (services.data ?? []).flatMap(({ id, name, compliance: { percent } }) => {
    if (percent === null) {
      return [];
    }
    const before = lightFor(percent, now);
    const after = lightFor(percent, next);
    return { id, name, percent, before, after, changes: before !== after };
  });
  const changed = rows.filter((row) => row.changes).length;
  const shown = rows.sort((a, b) => Number(b.changes) - Number(a.changes) || a.percent - b.percent).slice(0, SHOWN);
  return (
    <Stack gap={3}>
      <Stack gap={2}>
        <div className={styles.zones} aria-hidden>
          <span className={cx(styles.red)} style={share(next.yellow)} />
          <span className={cx(styles.yellow)} style={share(next.green - next.yellow)} />
          <span className={cx(styles.green)} style={share(100 - next.green)} />
        </div>
        <p className={styles.legend}>
          <span>Rojo, menos de {percentText(next.yellow)}</span>
          <span>Amarillo, desde {percentText(next.yellow)}</span>
          <span>Verde, desde {percentText(next.green)}</span>
        </p>
      </Stack>
      {rows.length > 0 ? (
        <div>
          <p role="status">
            <Strong>{changed === 0 ? "Con estos números ningún servicio cambia de color." : `Con estos números ${changed === 1 ? "cambia" : "cambian"} de color ${plural(changed, "servicio", "servicios")} de ${rows.length}.`}</Strong>
          </p>
          <ul className={styles.services} aria-label="Cómo quedarían los servicios">
            {shown.map(({ id, name, percent, before, after, changes }) => (
              <li key={id}>
                <strong>
                  {name}, {percentText(percent)}
                </strong>
                <LightPill of={after} />
                {changes ? <small>Hoy está: {LIGHT[before].label}</small> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Stack>
  );
}
