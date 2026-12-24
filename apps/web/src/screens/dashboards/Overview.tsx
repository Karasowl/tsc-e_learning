"use client";

/** Cómo vamos: una sola cifra grande, su semáforo y, para administración, cómo se ha movido por mes. */
import { ChartColumn, ClipboardList } from "lucide-react";
import type { AdminDashboard } from "@/lib/contract";
import { numberText, percentText, plural } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Button, Card, Empty, LIGHT_FILL, LightPill, Meter, MonthsChart, Section, Soft } from "@/ui";
import styles from "./dashboards.module.css";

type Totals = AdminDashboard["compliance"];

export const Overview = ({ compliance, title, months }: { compliance: Totals; title: string; months?: AdminDashboard["months"] }) => (
  <Section title="Cómo vamos">
    <div className={styles.overview}>
      <Overall of={compliance} title={title} />
      {!months ? null : months.some((month) => month.accredited > 0 || month.failed > 0) ? (
        <MonthsChart months={months} />
      ) : (
        <Empty icon={ChartColumn} title="Todavía no hay exámenes">
          Aquí se va a ver, mes con mes, cuántos se acreditan y cuántos se reprueban.
        </Empty>
      )}
    </div>
  </Section>
);

function Overall({ of: { assigned, accredited, percent, light, people }, title }: { of: Totals; title: string }) {
  const me = useMe();
  return assigned === 0 ? (
    <Empty icon={ClipboardList} title="Todavía no hay cursos asignados">
      En cuanto alguien tenga uno, aquí se ve cuántos se van acreditando.
    </Empty>
  ) : (
    <Card>
      <div className={styles.overall}>
        <div className={styles.overallHead}>
          <h3>{title}</h3>
          <LightPill of={light} />
        </div>
        <p className={styles.hero}>{percentText(percent)}</p>
        <Meter thick value={percent} text={null} tone={LIGHT_FILL[light]} ariaLabel={title} />
        <p>{accreditedText(accredited, assigned)}</p>
        <div className={styles.facts}>
          <Soft>{plural(people, "persona con cursos", "personas con cursos")}</Soft>
          {can(me, "PEOPLE_VIEW") ? (
            <Button variant="quiet" size="sm" href="/gestion/reportes">
              Ver el reporte
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

function accreditedText(accredited: number, assigned: number): string {
  const missing = assigned - accredited;
  if (accredited === 0) {
    return `${plural(assigned, "curso asignado", "cursos asignados")}, todavía sin acreditar.`;
  }
  return missing === 0
    ? `${plural(assigned, "curso asignado, y ya está acreditado", "cursos asignados, y todos están acreditados")}.`
    : `${numberText(accredited)} de ${numberText(assigned)} cursos asignados ya están acreditados. ${missing === 1 ? "Falta" : "Faltan"} ${numberText(missing)}.`;
}
