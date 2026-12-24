"use client";

/**
 * Los cursos asignados. Aquí está su tabla, y de aquí se importa también lo que se les puede
 * hacer (assignment-actions.tsx) y la ventana para asignar (assign.tsx).
 *
 *   const actions = useAssignmentActions(() => rows.reload());
 *   <AssignmentsTable rows={page.items} menu={(row) => <Menu label="Acciones" items={actions.menu([row])} />} />
 *   {actions.dialog}
 */
import type { ReactNode } from "react";
import { CalendarClock } from "lucide-react";
import type { AssignmentRow, TrainingStatus } from "@/lib/contract";
import { dateBrief, dateShort, daysUntil, dueText, percentText, scoreText } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { cx, DataTable, Meter, PersonLine, Pill, Soft, TRAINING, TrainingPill, type Column } from "@/ui";
import { CourseIcon, courseName } from "./course";
import styles from "./assignments.module.css";

export { AssignDialog, refreshAssignments } from "./assign";
export { useAssignmentActions } from "./assignment-actions";

/** "Espera capacitación en sitio" no cabe en media tarjeta: en el teléfono basta con lo primero. */
function StatusPill({ status }: { status: TrainingStatus }) {
  if (status !== "WAITING_SESSION") {
    return <TrainingPill of={status} />;
  }
  const { tone, icon } = TRAINING.WAITING_SESSION;
  return (
    <Pill tone={tone} icon={icon}>
      Espera capacitación<span className={styles.where}> en sitio</span>
    </Pill>
  );
}

/** Su estado y, si además se le pasó el plazo, también eso. */
export const StatusCell = ({ row }: { row: AssignmentRow }) => (
  <span className={styles.pills}>
    <StatusPill status={row.status} />
    {row.overdue && row.status !== "OVERDUE" ? (
      <Pill tone="bad" icon={CalendarClock}>
        Fuera de plazo
      </Pill>
    ) : null}
  </span>
);

/** Plazo, o hasta cuándo vale si ya lo acreditó. */
export function DateCell({ row }: { row: AssignmentRow }) {
  if (row.status === "COMPLETED" || row.status === "EXPIRED") {
    return row.accreditedUntil ? (
      <span className={cx(styles.date, row.status === "EXPIRED" && styles.late)}>
        {row.status === "EXPIRED" ? "Venció el" : "Vale hasta el"} {dateShort(row.accreditedUntil)}
      </span>
    ) : (
      <Soft>No caduca</Soft>
    );
  }
  if (row.status === "SUSPENDED") {
    return <Soft>{row.pauseText ?? "En pausa"}</Soft>;
  }
  if (!row.dueAt) {
    return <Soft>{row.status === "WAITING_SESSION" ? "Empieza al capacitarse" : "Sin fecha límite"}</Soft>;
  }
  const days = daysUntil(row.dueAt);
  return <span className={cx(days < 0 ? styles.late : days <= 3 && styles.soon)}>{days < -14 ? `Venció el ${dateBrief(row.dueAt)}` : dueText(days, row.dueAt)}</span>;
}

export function AssignmentsTable({
  rows,
  hide = [],
  label = "Cursos asignados",
  selected,
  onSelect,
  menu
}: {
  rows: readonly AssignmentRow[];
  /** Lo que ya se sabe por la pantalla: la persona en su expediente, el curso dentro del curso. */
  hide?: ReadonlyArray<"person" | "course" | "service">;
  label?: string;
  selected?: ReadonlySet<string>;
  onSelect?: (next: Set<string>) => void;
  menu?: (row: AssignmentRow) => ReactNode;
}) {
  const me = useMe();
  const showPerson = !hide.includes("person");
  const columns: Array<Column<AssignmentRow>> = [
    ...(showPerson
      ? [
          {
            key: "person",
            title: "Colaborador",
            main: true,
            cell: (row: AssignmentRow) => (
              <PersonLine
                person={row.person}
                detail={[row.person.employeeCode, hide.includes("service") ? row.person.jobTitle : row.service?.name].filter(Boolean).join(" · ")}
              />
            )
          }
        ]
      : []),
    ...(hide.includes("course")
      ? []
      : [
          {
            key: "course",
            title: "Curso",
            main: !showPerson,
            full: true,
            bare: true,
            cell: (row: AssignmentRow) =>
              showPerson ? (
                courseName(row.course.title)
              ) : (
                <span className={styles.course}>
                  <CourseIcon kind={row.course.kind} />
                  <span>
                    <strong>{courseName(row.course.title)}</strong>
                    {row.cycle > 1 ? <small>{row.status === "COMPLETED" ? `Renovado ${row.cycle - 1 === 1 ? "una vez" : `${row.cycle - 1} veces`}` : "Renovación"}</small> : null}
                  </span>
                </span>
              )
          }
        ]),
    {
      key: "status",
      title: "Estado",
      bare: true,
      cell: (row) => <StatusCell row={row} />
    },
    {
      key: "progress",
      title: "Avance",
      // Sin empezar o ya acreditado, el estado lo dice todo: la barra es para quien va a la mitad.
      cell: (row) =>
        row.progressPercent > 0 && row.status !== "COMPLETED" && row.status !== "EXPIRED" ? (
          <span className={styles.progress}>
            <Meter value={row.progressPercent} tone="red" text={null} ariaLabel="Avance" />
            <span className="nums">{percentText(Math.floor(row.progressPercent))}</span>
          </span>
        ) : null
    },
    { key: "date", title: "Fecha límite", cell: (row) => <DateCell row={row} /> },
    { key: "score", title: "Calificación", right: true, cell: (row) => scoreText(row.scorePercent ?? row.lastScorePercent) }
  ];
  return (
    <DataTable
      label={label}
      rows={rows}
      rowKey={(row) => row.id}
      columns={columns}
      {...(showPerson && can(me, "PEOPLE_VIEW") ? { href: (row: AssignmentRow) => `/gestion/personas/${row.person.id}` } : {})}
      {...(selected && onSelect ? { selected, onSelect } : {})}
      {...(menu ? { menu } : {})}
    />
  );
}
