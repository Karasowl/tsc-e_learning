"use client";

/** Los renglones del reporte: quién, qué curso, cómo va y desde cuándo. Lo demás está en el Excel. */
import type { AssignmentRow } from "@/lib/contract";
import { dateBrief, percentText, scoreText } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { DateCell, StatusCell } from "@/parts/assignments";
import { cx, DataTable, PersonLine, Soft, type Column } from "@/ui";
import styles from "./control.module.css";

/** La misma fecha que usa el filtro: la de acreditarse y, mientras no acredite, la de asignarse. */
const startText = ({ completedAt, cycle, assignedAt }: AssignmentRow) =>
  completedAt ? `Acreditó el ${dateBrief(completedAt)}` : `${cycle > 1 ? "Se renovó" : "Se asignó"} el ${dateBrief(assignedAt)}`;

const isHalfway = ({ status, progressPercent }: AssignmentRow) => progressPercent > 0 && status !== "COMPLETED" && status !== "EXPIRED";
const gradeText = (row: AssignmentRow) => scoreText(row.scorePercent ?? row.lastScorePercent);

const COLUMNS: Array<Column<AssignmentRow>> = [
  {
    key: "person",
    title: "Colaborador",
    main: true,
    cell: ({ person, service }) => (
      <span className={styles.person}>
        <PersonLine person={person} detail={[person.employeeCode, service?.name ?? person.jobTitle].filter(Boolean).join(" · ")} />
      </span>
    )
  },
  { key: "course", title: "Curso", full: true, bare: true, cell: ({ course }) => course.title },
  {
    key: "status",
    title: "Estado",
    cell: (row) => (
      <span className={styles.lines}>
        <StatusCell row={row} />
        {isHalfway(row) ? <Soft small>{percentText(Math.floor(row.progressPercent))} de avance</Soft> : null}
        {gradeText(row) ? <small className={styles.onCard}>Sacó {gradeText(row)}</small> : null}
      </span>
    )
  },
  {
    key: "dates",
    title: "Fechas",
    cell: (row) => (
      <span className={cx(styles.lines, styles.dates)}>
        {startText(row)}
        <small>
          <DateCell row={row} />
        </small>
      </span>
    )
  },
  { key: "score", title: "Calificación", right: true, cell: (row) => (gradeText(row) ? <span className={styles.onTable}>{gradeText(row)}</span> : null) }
];

export function TrainingTable({ rows }: { rows: readonly AssignmentRow[] }) {
  const me = useMe();
  return (
    <DataTable
      label="Cómo va cada persona en cada curso"
      rows={rows}
      rowKey={(row) => row.id}
      columns={COLUMNS}
      {...(can(me, "PEOPLE_VIEW") ? { href: ({ person }: AssignmentRow) => `/gestion/personas/${person.id}` } : {})}
    />
  );
}
