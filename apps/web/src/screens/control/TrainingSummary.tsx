/** El resumen de lo que está en la lista: cuánto va acreditado, de cuánta gente y qué falta. */
import type { ReactNode } from "react";
import type { TrainingReport } from "@/lib/contract";
import { numberText, percentText, plural } from "@/lib/format";
import { Card, ComplianceMeter, Soft, Stack } from "@/ui";
import styles from "./control.module.css";

const Figure = ({ label, value, hint }: { label: string; value: string; hint?: ReactNode }) => (
  <div>
    <dt>{label}</dt>
    <dd>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </dd>
  </div>
);

export function TrainingSummary({ of: { summary, counts } }: { of: TrainingReport }) {
  // Quien reprobó fuera de plazo cuenta aquí, y en la lista está en "Por reforzar".
  const both = summary.overdue - counts.OVERDUE;
  return (
    <Card>
      <div className={styles.summary}>
        <Stack gap={1}>
          <ComplianceMeter thick of={summary} label="Cumplimiento" noun={["curso asignado", "cursos asignados"]} />
          {counts.SUSPENDED > 0 ? <Soft small>{plural(counts.SUSPENDED, "más está en pausa y no cuenta", "más están en pausa y no cuentan")}</Soft> : null}
          {summary.ahead > 0 ? (
            <Soft small>{plural(summary.ahead, "más se adelanta por gusto y cuenta al acreditarse", "más se adelantan por gusto y cuentan al acreditarse")}</Soft>
          ) : null}
        </Stack>
        <dl className={styles.figures}>
          <Figure label="Colaboradores" value={numberText(summary.people)} />
          <Figure label="Calificación promedio" value={summary.averageScore === null ? "Sin exámenes" : percentText(summary.averageScore)} />
          <Figure
            label="Fuera de plazo"
            value={numberText(summary.overdue)}
            hint={both > 0 ? `Incluye ${numberText(both)} que también ${both === 1 ? "está" : "están"} por reforzar` : null}
          />
          <Figure label="Por reforzar" value={numberText(summary.reinforcement)} />
        </dl>
      </div>
    </Card>
  );
}
