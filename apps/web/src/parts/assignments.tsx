"use client";

/**
 * Los cursos asignados: su tabla, lo que se les puede hacer y la ventana para asignar.
 *
 *   const actions = useAssignmentActions(() => rows.reload());
 *   <AssignmentsTable rows={page.items} menu={(row) => <Menu label="Acciones" items={actions.menu([row])} />} />
 *   {actions.dialog}
 */
import { useState, type ReactNode } from "react";
import { Bell, CalendarClock, CirclePause, CirclePlay, MapPin, RotateCcw, Trash2, type LucideIcon } from "lucide-react";
import { api } from "@/lib/api";
import type {
  AssignInput,
  AssignmentAction,
  AssignmentBulkInput,
  AssignmentRow,
  AssignResult,
  BulkResult,
  CourseRef,
  IsoDate,
  PersonOption,
  PersonRef,
  ServiceRef,
  ServiceRow,
  TrainingStatus
} from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { dateBrief, dateShort, daysUntil, dueText, plural, scoreText } from "@/lib/format";
import { can, isAdmin, useMe } from "@/lib/session";
import {
  askText,
  Button,
  Callout,
  Check,
  confirmAction,
  CoursePicker,
  cx,
  DataTable,
  DateField,
  Dialog,
  Menu,
  Meter,
  PeoplePicker,
  PersonLine,
  Pill,
  Problem,
  Segments,
  ServicePicker,
  Soft,
  Stack,
  TrainingPill,
  type Column,
  type MenuItem
} from "@/ui";
import { CourseIcon } from "./course";
import styles from "./assignments.module.css";

/** Todo lo que cambia cuando se mueve una asignación. */
export const refreshAssignments = () =>
  refresh("/assignments", "/reports/training", "/people", "/services", "/admin/courses", "/dashboard", "/me/");

// ---------------------------------------------------------------------------
// Tabla
// ---------------------------------------------------------------------------

/** Plazo, o hasta cuándo vale si ya lo acreditó. */
function DateCell({ row }: { row: AssignmentRow }) {
  if (row.status === "COMPLETED" || row.status === "EXPIRED") {
    return row.accreditedUntil ? (
      <span className={cx(row.status === "EXPIRED" && styles.late)}>
        {row.status === "EXPIRED" ? "Venció el" : "Vale hasta el"} {dateShort(row.accreditedUntil)}
      </span>
    ) : (
      <Soft>No caduca</Soft>
    );
  }
  if (!row.dueAt || row.status === "SUSPENDED") {
    return <Soft>{row.status === "SUSPENDED" ? (row.pauseText ?? "En pausa") : "Sin fecha límite"}</Soft>;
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
            cell: (row: AssignmentRow) =>
              showPerson ? (
                row.course.title
              ) : (
                <span className={styles.course}>
                  <CourseIcon kind={row.course.kind} />
                  <span>
                    <strong>{row.course.title}</strong>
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
      cell: (row) => (
        <span className={styles.pills}>
          <TrainingPill of={row.status} />
          {row.overdue && row.status !== "OVERDUE" ? (
            <Pill tone="bad" icon={CalendarClock}>
              Fuera de plazo
            </Pill>
          ) : null}
        </span>
      )
    },
    {
      key: "progress",
      title: "Avance",
      cell: (row) => (
        <span className={styles.progress}>
          <Meter value={row.progressPercent} tone={row.status === "COMPLETED" ? "ok" : "red"} text={null} ariaLabel="Avance" />
          <span className="nums">{scoreText(row.progressPercent)}</span>
        </span>
      )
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

// ---------------------------------------------------------------------------
// Qué se les puede hacer
// ---------------------------------------------------------------------------

const OPEN: TrainingStatus[] = ["NOT_STARTED", "IN_PROGRESS", "WAITING_SESSION", "REINFORCEMENT", "OVERDUE"];
const isOpen = (row: AssignmentRow) => OPEN.includes(row.status);

type Option = { action: AssignmentAction; label: string; icon: LucideIcon; when: (row: AssignmentRow) => boolean };
const OPTIONS: Option[] = [
  { action: "REMIND", label: "Mandar recordatorio", icon: Bell, when: (row) => isOpen(row) && row.status !== "REINFORCEMENT" },
  { action: "EXTEND", label: "Cambiar la fecha límite", icon: CalendarClock, when: isOpen },
  { action: "MARK_TRAINED", label: "Ya tomó la capacitación en sitio", icon: MapPin, when: isOpen },
  { action: "RENEW", label: "Pedir que lo renueve", icon: RotateCcw, when: (row) => row.status === "COMPLETED" || row.status === "EXPIRED" },
  { action: "PAUSE", label: "Poner en pausa", icon: CirclePause, when: isOpen },
  { action: "RESUME", label: "Quitar la pausa", icon: CirclePlay, when: (row) => row.status === "SUSPENDED" }
];

/** "a Luis Pérez en Rondines" o "a 12 asignaciones". */
const target = (rows: readonly AssignmentRow[]) => {
  const [first] = rows;
  return rows.length === 1 && first ? `a ${first.person.name} en ${first.course.title}` : `en ${plural(rows.length, "asignación", "asignaciones")}`;
};

type Asking = { action: "EXTEND" | "RENEW" | "MARK_TRAINED"; rows: AssignmentRow[] };

export function useAssignmentActions(onDone?: () => void) {
  const me = useMe();
  const [asking, setAsking] = useState<Asking | null>(null);
  const change = useAction((input: AssignmentBulkInput) => api.post<BulkResult>("/assignments/bulk", input), {
    ok: (result) => result.message,
    onDone: () => {
      setAsking(null);
      refreshAssignments();
      onDone?.();
    }
  });

  const run = async (action: AssignmentAction, all: readonly AssignmentRow[]) => {
    const when = action === "REMOVE" ? isOpen : (OPTIONS.find((option) => option.action === action)?.when ?? (() => true));
    const rows = all.filter(when);
    const ids = rows.map((row) => row.id);
    if (action === "EXTEND" || action === "RENEW" || action === "MARK_TRAINED") {
      setAsking({ action, rows });
    } else if (action === "REMOVE") {
      const sure = await confirmAction({
        title: rows.length === 1 ? `¿Quitarle ${rows[0]?.course.title} a ${rows[0]?.person.name}?` : `¿Quitar ${plural(rows.length, "asignación", "asignaciones")}?`,
        body: "Lo que ya tenga avance se queda en pausa y conserva su historia.",
        confirm: "Quitar",
        danger: true
      });
      if (sure) {
        await change.run({ ids, action });
      }
    } else if (action === "PAUSE") {
      const reason = await askText({
        title: `¿Poner en pausa ${target(rows)}?`,
        body: "Mientras esté en pausa no corre el plazo ni cuenta en el cumplimiento.",
        label: "Motivo",
        placeholder: "Vacaciones, incapacidad, cambio de servicio",
        confirm: "Poner en pausa",
        optional: true
      });
      if (reason !== null) {
        await change.run({ ids, action, ...(reason ? { reason } : {}) });
      }
    } else {
      await change.run({ ids, action });
    }
  };

  const allowed = (option: Option) => can(me, option.action === "MARK_TRAINED" ? "TRAINING_RELEASE" : "ASSIGNMENTS_MANAGE");
  /** Opciones para una o varias. Solo salen las que a alguna le sirven y esta persona puede hacer. */
  const menu = (rows: readonly AssignmentRow[]): MenuItem[] => {
    const items: MenuItem[] = OPTIONS.filter((option) => allowed(option) && rows.some(option.when)).map(({ action, label, icon }) => ({
      label,
      icon,
      onSelect: () => void run(action, rows)
    }));
    return can(me, "ASSIGNMENTS_MANAGE") && rows.some(isOpen)
      ? [...items, "line", { label: "Quitar el curso", icon: Trash2, danger: true, onSelect: () => void run("REMOVE", rows) }]
      : items;
  };
  /** Botones para la barra de lo seleccionado. */
  const bulk = (rows: readonly AssignmentRow[]) => (
    <>
      {OPTIONS.slice(0, 2).map((option) =>
        allowed(option) && rows.some(option.when) ? (
          <Button key={option.action} size="sm" icon={option.icon} busy={change.busy} onClick={() => void run(option.action, rows)}>
            {option.action === "REMIND" ? "Recordar" : "Cambiar fecha"}
          </Button>
        ) : null
      )}
      <Menu label="Más acciones" boxed items={menu(rows)} />
    </>
  );
  return {
    run,
    menu,
    bulk,
    busy: change.busy,
    dialog: asking ? (
      <DateDialog
        key={asking.action}
        asking={asking}
        busy={change.busy}
        onClose={() => setAsking(null)}
        onSave={(input) => void change.run({ ids: asking.rows.map((row) => row.id), action: asking.action, ...input })}
      />
    ) : null
  };
}

const DATE_TEXT = {
  EXTEND: { title: "Cambiar la fecha límite", label: "Nueva fecha límite", save: "Cambiar fecha" },
  RENEW: { title: "Pedir que lo renueve", label: "Fecha límite", save: "Pedir renovación" },
  MARK_TRAINED: { title: "Capacitación en sitio", label: "¿Qué día la tomó?", save: "Registrar" }
};

function DateDialog({
  asking,
  busy,
  onClose,
  onSave
}: {
  asking: Asking;
  busy: boolean;
  onClose: () => void;
  onSave: (input: { dueAt?: IsoDate | null; trainedAt?: IsoDate }) => void;
}) {
  const { action, rows } = asking;
  const [now] = useState(() => new Date().toISOString());
  const [date, setDate] = useState<IsoDate | null>(action === "MARK_TRAINED" ? now : null);
  const [missing, setMissing] = useState(false);
  const text = DATE_TEXT[action];
  const people = new Set(rows.map((row) => row.person.id)).size;
  const [first] = rows;
  return (
    <Dialog
      open
      size="small"
      title={text.title}
      lead={rows.length === 1 ? `${first?.person.name}, ${first?.course.title}` : `${plural(rows.length, "asignación", "asignaciones")} de ${plural(people, "persona", "personas")}`}
      onClose={onClose}
      onSubmit={() => {
        if (action === "RENEW") {
          onSave(date ? { dueAt: date } : {});
        } else if (!date) {
          setMissing(true);
        } else {
          onSave(action === "MARK_TRAINED" ? { trainedAt: date } : { dueAt: date });
        }
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={busy}>
            {text.save}
          </Button>
        </>
      }
    >
      <DateField
        label={text.label}
        value={date}
        onChange={(next) => {
          setDate(next);
          setMissing(false);
        }}
        edge={action === "MARK_TRAINED" ? "start" : "end"}
        optional={action === "RENEW"}
        {...(action === "MARK_TRAINED" ? { max: now } : { min: now })}
        {...(action === "RENEW" ? { hint: "Si la dejas vacía vale el plazo de costumbre del curso. Lo que ya acreditó le sigue contando hasta que venza." } : {})}
        {...(action === "MARK_TRAINED" ? { hint: "Con esto se le abre el examen si ya terminó las clases." } : {})}
        {...(missing ? { error: "Escoge la fecha." } : {})}
      />
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Asignar
// ---------------------------------------------------------------------------

type To = "PEOPLE" | "SERVICES" | "EVERYONE";
type Due = "COURSE" | "DATE" | "NONE";

/** Asigna cursos a personas sueltas, a servicios completos o a toda la empresa. */
export function AssignDialog({
  courses: fixedCourses,
  people: fixedPeople,
  service,
  onClose,
  onDone
}: {
  /** Ya se sabe qué curso: se abrió desde él. */
  courses?: CourseRef[];
  /** Ya se sabe a quién: se abrió desde su expediente. */
  people?: Array<Pick<PersonRef, "id" | "name">>;
  /** Se abrió desde un servicio: sale escogido. */
  service?: ServiceRef;
  onClose: () => void;
  onDone?: (result: AssignResult) => void;
}) {
  const me = useMe();
  const [courses, setCourses] = useState<CourseRef[]>(fixedCourses ?? []);
  const [to, setTo] = useState<To>(service ? "SERVICES" : "PEOPLE");
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [services, setServices] = useState<ServiceRef[]>(service ? [service] : []);
  const [due, setDue] = useState<Due>("COURSE");
  const [dueAt, setDueAt] = useState<IsoDate | null>(null);
  const [trained, setTrained] = useState(false);
  const [now] = useState(() => new Date().toISOString());
  const [trainedAt, setTrainedAt] = useState<IsoDate | null>(now);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const assign = useAction((input: AssignInput) => api.post<AssignResult>("/assignments", input), {
    inline: true,
    ok: (result) => result.message,
    onDone: (result) => {
      refreshAssignments();
      onDone?.(result);
      onClose();
    }
  });

  const submit = async () => {
    const wrong: Record<string, string> = {
      ...(courses.length === 0 ? { courses: "Escoge por lo menos un curso." } : {}),
      ...(!fixedPeople && to === "PEOPLE" && people.length === 0 ? { people: "Escoge a quién se le asigna." } : {}),
      ...(!fixedPeople && to === "SERVICES" && services.length === 0 ? { services: "Escoge por lo menos un servicio." } : {}),
      ...(due === "DATE" && !dueAt ? { dueAt: "Escoge la fecha." } : {}),
      ...(trained && !trainedAt ? { trainedAt: "Escoge qué día la tomaron." } : {})
    };
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) {
      return;
    }
    const everyone = !fixedPeople && to === "EVERYONE";
    if (
      everyone &&
      !(await confirmAction({
        title: "¿Asignar a toda la empresa?",
        body: `Le va a llegar ${courses.length === 1 ? courses[0]?.title : `${courses.length} cursos`} a cada colaborador activo, con su aviso.`,
        confirm: "Asignar a todos"
      }))
    ) {
      return;
    }
    await assign.run({
      courseIds: courses.map((course) => course.id),
      ...(fixedPeople ? { userIds: fixedPeople.map((person) => person.id) } : {}),
      ...(!fixedPeople && to === "PEOPLE" ? { userIds: people.map((person) => person.id) } : {}),
      ...(!fixedPeople && to === "SERVICES" ? { serviceIds: services.map((item) => item.id) } : {}),
      ...(everyone ? { everyone: true } : {}),
      ...(due === "NONE" ? { dueDays: null } : {}),
      ...(due === "DATE" && dueAt ? { dueAt } : {}),
      ...(trained && trainedAt ? { trainedAt } : {})
    });
  };

  // Al escogerlo de la lista, cada servicio ya trae cuántas personas tiene.
  const reach = services.reduce((sum, item) => sum + ((item as Partial<ServiceRow>).people ?? 0), 0);
  const dirty = people.length > 0 || (!fixedCourses && courses.length > 0) || (!service && services.length > 0);
  return (
    <Dialog
      open
      title={fixedPeople?.length === 1 ? `Asignar cursos a ${fixedPeople[0]?.name}` : fixedCourses?.length === 1 ? `Asignar ${fixedCourses[0]?.title}` : "Asignar cursos"}
      {...(fixedPeople && fixedPeople.length > 1 ? { lead: `A ${plural(fixedPeople.length, "persona escogida", "personas escogidas")}.` } : {})}
      onClose={onClose}
      dirty={dirty}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={assign.busy}>
            Asignar
          </Button>
        </>
      }
    >
      <Stack gap={6}>
        {fixedCourses ? null : <CoursePicker label="¿Qué cursos?" value={courses} onChange={setCourses} error={errors.courses} />}
        {fixedPeople ? null : (
          <Stack gap={3}>
            <Segments
              label="¿A quién?"
              value={to}
              onChange={setTo}
              items={[
                { key: "PEOPLE", label: "Personas" },
                { key: "SERVICES", label: "Servicios" },
                ...(isAdmin(me) ? [{ key: "EVERYONE" as const, label: "Toda la empresa" }] : [])
              ]}
            />
            {to === "PEOPLE" ? (
              <PeoplePicker
                label="¿A quiénes?"
                value={people}
                onChange={setPeople}
                error={errors.people}
                query={fixedCourses?.length === 1 ? { courseId: fixedCourses[0]?.id, exclude: "enrolled" } : {}}
                {...(fixedCourses?.length === 1 ? { hint: "Quienes ya lo tienen no salen en la lista." } : {})}
              />
            ) : to === "SERVICES" ? (
              <ServicePicker
                label="¿A qué servicios?"
                value={services}
                onChange={setServices}
                error={errors.services}
                hint={
                  reach > 0
                    ? `Le llega a ${plural(reach, "persona", "personas")}. Quien ya lo tiene se queda como está.`
                    : "Le llega a quienes trabajan hoy ahí. Quien ya lo tiene se queda como está."
                }
              />
            ) : (
              <Callout>Le llega a cada colaborador activo. Quien ya lo tiene se queda como está.</Callout>
            )}
          </Stack>
        )}
        <Stack gap={3}>
          <strong className={styles.label}>Fecha límite</strong>
          <Segments
            label="Fecha límite"
            value={due}
            onChange={setDue}
            items={[
              { key: "COURSE", label: "La del curso" },
              { key: "DATE", label: "Escoger" },
              { key: "NONE", label: "Sin límite" }
            ]}
          />
          {due === "DATE" ? <DateField label="Tienen hasta el" value={dueAt} onChange={setDueAt} edge="end" min={now} error={errors.dueAt} /> : null}
        </Stack>
        {can(me, "TRAINING_RELEASE") ? (
          <Stack gap={3}>
            <Check
              label="Ya tomaron la capacitación en sitio"
              hint="Queda registrada y el plazo corre desde ese día."
              checked={trained}
              onChange={setTrained}
            />
            {trained ? <DateField label="¿Qué día?" value={trainedAt} onChange={setTrainedAt} max={now} error={errors.trainedAt} /> : null}
          </Stack>
        ) : null}
        <Problem of={assign.problem} />
      </Stack>
    </Dialog>
  );
}
