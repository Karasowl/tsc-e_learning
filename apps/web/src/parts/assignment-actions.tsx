"use client";

/** Lo que se le puede hacer a una o a varias asignaciones, con sus preguntas y sus fechas. */
import { useState } from "react";
import { Bell, CalendarClock, CirclePause, CirclePlay, MapPin, RotateCcw, Trash2, type LucideIcon } from "lucide-react";
import { api } from "@/lib/api";
import type { AssignmentAction, AssignmentBulkInput, AssignmentRow, BulkResult, IsoDate, TrainingStatus } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { plural } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { askText, Button, confirmAction, DateField, Dialog, Menu, Stack, type MenuItem } from "@/ui";
import { refreshAssignments } from "./assign";

const OPEN: TrainingStatus[] = ["NOT_STARTED", "IN_PROGRESS", "WAITING_SESSION", "REINFORCEMENT", "OVERDUE"];
const isOpen = (row: AssignmentRow) => OPEN.includes(row.status);

type Option = {
  action: AssignmentAction;
  label: string;
  /** Lo mismo, para varias personas. */
  many?: string;
  icon: LucideIcon;
  when: (row: AssignmentRow) => boolean;
};
const OPTIONS: Option[] = [
  { action: "REMIND", label: "Mandar recordatorio", icon: Bell, when: (row) => isOpen(row) && row.status !== "REINFORCEMENT" },
  { action: "EXTEND", label: "Cambiar la fecha límite", icon: CalendarClock, when: isOpen },
  { action: "MARK_TRAINED", label: "Ya tomó la capacitación en sitio", many: "Ya tomaron la capacitación en sitio", icon: MapPin, when: isOpen },
  {
    action: "RENEW",
    label: "Pedir que lo renueve",
    many: "Pedir que lo renueven",
    icon: RotateCcw,
    when: (row) => row.status === "COMPLETED" || row.status === "EXPIRED"
  },
  { action: "PAUSE", label: "Poner en pausa", icon: CirclePause, when: isOpen },
  { action: "RESUME", label: "Quitar la pausa", icon: CirclePlay, when: (row) => row.status === "SUSPENDED" }
];

const peopleIn = (rows: readonly AssignmentRow[]) => new Set(rows.map((row) => row.person.id)).size;
/** El curso, si todas son del mismo. */
const onlyCourse = (rows: readonly AssignmentRow[]) => (new Set(rows.map((row) => row.course.id)).size === 1 ? rows[0]?.course.title : undefined);
/** De quién se habla: "Luis Pérez" o "12 personas". */
const whoText = (rows: readonly AssignmentRow[]) =>
  peopleIn(rows) === 1 ? (rows[0]?.person.name ?? "") : plural(peopleIn(rows), "persona", "personas");
const countText = (rows: readonly AssignmentRow[]) => `${plural(rows.length, "asignación", "asignaciones")} de ${whoText(rows)}`;

/** Lo que ya tiene historia no se borra al quitarlo: queda en pausa. */
const hasHistory = (row: AssignmentRow) =>
  row.progressPercent > 0 || row.cycle > 1 || row.lastScorePercent !== null || Boolean(row.lastActivityAt ?? row.trainedAt ?? row.completedAt);

/** Qué le va a pasar a cada una. Lo que se borra y todavía se pide vuelve a salir solo. */
function RemoveText({ rows }: { rows: readonly AssignmentRow[] }) {
  const kept = rows.filter(hasHistory).length;
  const back = rows.filter((row) => !hasHistory(row) && row.requiredText);
  const gone = rows.length - kept - back.length;
  if (rows.length === 1) {
    return (
      <p>
        {kept
          ? "Ya tiene avance, así que se queda en pausa y conserva su historia."
          : back[0]
            ? `${back[0].requiredText} Si se lo quitas le va a volver a salir. Para que no lo tome, mejor ponlo en pausa.`
            : "Todavía no lo empieza, así que se borra de su lista."}
      </p>
    );
  }
  return (
    <Stack gap={3}>
      {kept > 0 ? <p>{plural(kept, "ya tiene avance: se queda en pausa y conserva su historia.", "ya tienen avance: se quedan en pausa y conservan su historia.")}</p> : null}
      {back.length > 0 ? (
        <p>
          {plural(back.length, "todavía la pide", "todavía las pide")} su servicio, su puesto o toda la empresa:{" "}
          {back.length === 1 ? "va a volver a salir. Para que no la tome, mejor ponla en pausa." : "van a volver a salir. Para que no las tomen, mejor ponlas en pausa."}
        </p>
      ) : null}
      {gone > 0 ? <p>{plural(gone, "todavía no empieza: se borra.", "todavía no empiezan: se borran.")}</p> : null}
    </Stack>
  );
}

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
        title: onlyCourse(rows) ? `¿Quitarle ${onlyCourse(rows)} a ${whoText(rows)}?` : `¿Quitar ${countText(rows)}?`,
        body: <RemoveText rows={rows} />,
        confirm: "Quitar",
        danger: true
      });
      if (sure) {
        await change.run({ ids, action });
      }
    } else if (action === "PAUSE") {
      const reason = await askText({
        title: onlyCourse(rows) ? `¿Poner en pausa a ${whoText(rows)} en ${onlyCourse(rows)}?` : `¿Poner en pausa ${countText(rows)}?`,
        body: "Mientras esté en pausa no corre el plazo ni cuenta en el cumplimiento.",
        label: "Motivo",
        hint: "Queda anotado para administración.",
        placeholder: "Vacaciones, incapacidad, cambio de servicio",
        confirm: "Poner en pausa",
        optional: true
      });
      if (reason !== null) {
        await change.run({ ids, action, ...(reason ? { reason } : {}) });
      }
    } else {
      const people = peopleIn(rows);
      const sure =
        action !== "REMIND" ||
        people === 1 ||
        (await confirmAction({
          title: `¿Mandarle recordatorio a ${plural(people, "persona", "personas")}?`,
          body: "A cada una le llega un aviso con lo que le falta y su fecha límite. Quien ya recibió uno hoy no recibe otro.",
          confirm: "Mandar recordatorio"
        }));
      if (sure) {
        await change.run({ ids, action });
      }
    }
  };

  const allowed = (option: Option) => can(me, option.action === "MARK_TRAINED" ? "TRAINING_RELEASE" : "ASSIGNMENTS_MANAGE");
  /** Opciones para una o varias. Solo salen las que a alguna le sirven y esta persona puede hacer. */
  const menu = (rows: readonly AssignmentRow[]): MenuItem[] => {
    const items: MenuItem[] = OPTIONS.filter((option) => allowed(option) && rows.some(option.when)).map(({ action, label, many, icon }) => ({
      label: peopleIn(rows) > 1 ? (many ?? label) : label,
      icon,
      onSelect: () => void run(action, rows)
    }));
    return can(me, "ASSIGNMENTS_MANAGE") && rows.some(isOpen)
      ? [...items, "line", { label: rows.length > 1 && !onlyCourse(rows) ? "Quitar los cursos" : "Quitar el curso", icon: Trash2, danger: true, onSelect: () => void run("REMOVE", rows) }]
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

const dateText = (action: Asking["action"], many: boolean) =>
  ({
    EXTEND: { title: "Cambiar la fecha límite", label: "Nueva fecha límite", hint: undefined, save: "Cambiar fecha" },
    RENEW: {
      title: many ? "Pedir que lo renueven" : "Pedir que lo renueve",
      label: "Fecha límite",
      hint: `Si la dejas vacía vale el plazo de costumbre del curso. ${many ? "Lo que ya acreditaron les" : "Lo que ya acreditó le"} sigue contando hasta que venza.`,
      save: "Pedir renovación"
    },
    MARK_TRAINED: {
      title: "Capacitación en sitio",
      label: many ? "¿Qué día la tomaron?" : "¿Qué día la tomó?",
      hint: many ? "Con esto se les abre el examen a quienes ya terminaron las clases." : "Con esto se le abre el examen si ya terminó las clases.",
      save: "Registrar"
    }
  })[action];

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
  const text = dateText(action, peopleIn(rows) > 1);
  return (
    <Dialog
      open
      size="small"
      title={text.title}
      lead={onlyCourse(rows) ? `${whoText(rows)}, ${onlyCourse(rows)}` : countText(rows)}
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
        hint={text.hint}
        {...(missing ? { error: "Escoge la fecha." } : {})}
      />
    </Dialog>
  );
}
