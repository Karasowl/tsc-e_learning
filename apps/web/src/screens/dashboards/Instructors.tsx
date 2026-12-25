"use client";

/** Los instructores comparados. Primero, a quien se le juntan más refuerzos. */
import { useState } from "react";
import type { SuperadminDashboard } from "@/lib/contract";
import { numberText, percentText, plural } from "@/lib/format";
import { Button, type Column, cx, DataTable, Empty, PersonLine, Section, Soft } from "@/ui";
import { ratingText } from "../people/staff/SurveyResults";
import styles from "./dashboards.module.css";

type Row = SuperadminDashboard["instructors"][number];

const COLUMNS: Column<Row>[] = [
  { key: "instructor", title: "Instructor", main: true, cell: (row) => <PersonLine person={row.instructor} /> },
  { key: "courses", title: "Cursos", right: true, cell: (row) => numberText(row.courses) },
  { key: "people", title: "Colaboradores", right: true, cell: (row) => numberText(row.people) },
  {
    key: "passed",
    title: "Exámenes aprobados",
    right: true,
    cell: (row) => (row.passRate === null ? <Soft>Sin exámenes</Soft> : percentText(row.passRate))
  },
  {
    key: "survey",
    title: "Cómo lo evalúan",
    right: true,
    cell: (row) => (row.survey === null ? <Soft>Faltan respuestas</Soft> : ratingText(row.survey))
  },
  { key: "reinforcements", title: "Refuerzos por hacer", right: true, cell: (row) => numberText(row.openReinforcements) }
];

/** `shown`: cuántos salen de entrada. En el teléfono cada uno es una tarjeta y diez empujan todo lo demás. */
export function Instructors({ rows, shown }: { rows: Row[]; shown: number }) {
  const [all, setAll] = useState(false);
  return (
    <Section
      title="Instructores"
      lead={rows.length > 0 ? "Su gente, sus resultados de los últimos seis meses y cómo los evalúan." : undefined}
      action={
        rows.length > 0 ? (
          <Button variant="quiet" size="sm" href="/gestion/instructores">
            Ver todos
          </Button>
        ) : null
      }
    >
      {rows.length > 0 ? (
        <div className={cx(styles.compared)}>
          <DataTable
            label="Instructores"
            rows={all ? rows : rows.slice(0, shown)}
            rowKey={(row) => row.instructor.id}
            href={(row) => `/gestion/instructores?ver=${row.instructor.id}`}
            columns={COLUMNS}
          />
        </div>
      ) : (
        <Empty title="Todavía no hay instructores" action={<Button href="/gestion/instructores">Nombrar al primero</Button>}>
          Aquí se comparan sus cursos, los resultados de su gente y cómo los evalúan.
        </Empty>
      )}
      {rows.length > shown ? (
        <Button wide onClick={() => setAll(!all)}>
          {all ? "Ver menos" : `Ver a ${plural(rows.length - shown, "instructor", "instructores")} más`}
        </Button>
      ) : null}
    </Section>
  );
}
