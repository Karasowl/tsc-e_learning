"use client";

/** Cómo vamos: una sola cifra grande, su semáforo y cómo se ha movido por mes. */
import type { ReactNode } from "react";
import { ClipboardList } from "lucide-react";
import type { AdminDashboard } from "@/lib/contract";
import { numberText, percentText, plural } from "@/lib/format";
import { Button, Card, Empty, LIGHT_FILL, LightPill, Meter, Section, Soft } from "@/ui";
import styles from "./dashboards.module.css";

export function Overview({ compliance, title, children }: { compliance: AdminDashboard["compliance"]; title: string; children?: ReactNode }) {
  return (
    <Section title="Cómo vamos">
      <div className={styles.overview}>
        <Overall of={compliance} title={title} />
        {children}
      </div>
    </Section>
  );
}

function Overall({ of: { assigned, accredited, percent, light, people }, title }: { of: AdminDashboard["compliance"]; title: string }) {
  const missing = assigned - accredited;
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
        <p>
          {numberText(accredited)} de {plural(assigned, "curso asignado ya está acreditado", "cursos asignados ya están acreditados")}.{" "}
          {missing > 0 ? `${missing === 1 ? "Falta" : "Faltan"} ${numberText(missing)}.` : "No falta ninguno."}
        </p>
        <div className={styles.facts}>
          <Soft>{plural(people, "persona con cursos", "personas con cursos")}</Soft>
          <Button variant="quiet" size="sm" href="/gestion/reportes">
            Ver el reporte
          </Button>
        </div>
      </div>
    </Card>
  );
}
