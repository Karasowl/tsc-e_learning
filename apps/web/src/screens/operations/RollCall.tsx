"use client";

/** Pasar lista con el pulgar: dos botones grandes por persona, que se guardan al tocarlos. */
import { memo, useRef, useState } from "react";
import { Check, CheckCheck, CloudOff, NotebookPen, UserPlus, X, type LucideIcon } from "lucide-react";
import type { SessionDetail } from "@/lib/contract";
import { normalize, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { dropRefusedMarks, retryMarks, useMarksWaiting, usePendingMarks } from "@/lib/roll-call";
import { askText, Button, Callout, Card, cx, Empty, SearchField, Section, Segments, Stack, toast } from "@/ui";
import { markPeople, type Attendance } from "./attendance";
import styles from "./roll-call.module.css";

/** Con más gente que esta ya conviene poder buscar. */
const SEARCHABLE = 12;

type Part = "ATTENDANCE" | "PRACTICE";

export function RollCall({ session, rows, onAdd }: { session: SessionDetail; rows: Attendance[]; onAdd: () => void }) {
  const { id, status } = session;
  const [part, setPart] = useState<Part>("ATTENDANCE");
  const [search, setSearch] = useState("");
  const waiting = useMarksWaiting();
  const wide = useMedia("(min-width: 768px)");
  const closed = status === "DONE";
  const unmarked = rows.filter((row) => row.attended === null);
  const found = rows.filter((row) => normalize(`${row.person.name} ${row.person.employeeCode ?? ""}`).includes(normalize(search)));
  const anyone = rows.some((row) => row.attended);

  const markAll = () => {
    const before = unmarked.map(({ person, attended, practiceOk, notes }) => ({ person, attended, practiceOk, notes }));
    markPeople(id, unmarked, { attended: true });
    toast.ok(`Marcaste ${plural(before.length, "asistencia", "asistencias")}.`, { label: "Deshacer", run: () => markPeople(id, before) });
  };

  const add = (
    <Button size={wide ? "sm" : "md"} icon={UserPlus} onClick={onAdd}>
      Agregar a quien llegó
    </Button>
  );
  if (rows.length === 0) {
    return (
      <Section title="Lista">
        <Empty title="Todavía no hay nadie en la lista" action={add}>
          Agrega a las personas conforme lleguen.
        </Empty>
      </Section>
    );
  }
  return (
    <Section
      title={closed ? "Corregir la lista" : "Lista"}
      count={rows.length}
      action={
        <>
          {/* Uno a uno siempre se puede. Este es para cuando llegaron todos o casi todos. */}
          {unmarked.length > 1 && !closed ? (
            <Button size="sm" icon={CheckCheck} onClick={markAll}>
              {unmarked.length === rows.length ? "Asistieron todos" : `Asistieron los ${unmarked.length} sin marcar`}
            </Button>
          ) : null}
          {wide ? add : null}
        </>
      }
    >
      <Refused sessionId={id} />
      <Stack gap={3}>
        <div className={styles.parts}>
          <Segments
            label="Qué se marca"
            value={part}
            onChange={setPart}
            items={[
              { key: "ATTENDANCE", label: "Asistencia" },
              { key: "PRACTICE", label: "Práctica" }
            ]}
          />
        </div>
        {rows.length > SEARCHABLE ? <SearchField label="Buscar en la lista" value={search} onChange={setSearch} wait={0} /> : null}
      </Stack>
      <Card flush>
        {part === "PRACTICE" && !anyone ? <p className={cx(styles.empty, styles.onlyPhone)}>Primero marca quién asistió. La práctica se califica solo a quien estuvo.</p> : null}
        {found.length === 0 ? <p className={styles.empty}>Nadie con ese nombre en la lista. Si llegó sin invitación, agrégalo.</p> : null}
        <ul className={cx(styles.roll, part === "PRACTICE" && styles.practice)} aria-label="Lista de asistencia">
          {found.map((row) => (
            <Person key={row.person.id} row={row} sessionId={id} closed={closed} stuck={waiting && row.pending} />
          ))}
        </ul>
      </Card>
      {/* En el teléfono la lista va primero: a quien falta se le busca, y si no está se agrega aquí. */}
      {wide ? null : add}
    </Section>
  );
}

/** Lo que no se aceptó no se pierde ni se queda callado: se ve quién y por qué. */
function Refused({ sessionId }: { sessionId: string }) {
  const refused = Object.values(usePendingMarks(sessionId)).filter((mark) => mark.problem !== undefined);
  const [first] = refused;
  return first ? (
    <div role="alert">
      <Callout
        tone="bad"
        title={refused.length === 1 ? `No se guardó la asistencia de ${first.person.name}` : `No se guardó la asistencia de ${refused.length} personas`}
        action={
          <>
            <Button size="sm" onClick={() => retryMarks(sessionId)}>
              Intentar otra vez
            </Button>
            <Button size="sm" variant="quiet" onClick={() => dropRefusedMarks(sessionId)}>
              Dejar como estaba
            </Button>
          </>
        }
      >
        {first.problem}
      </Callout>
    </div>
  ) : null;
}

const Person = memo(function Person({ row, sessionId, closed, stuck }: { row: Attendance; sessionId: string; closed: boolean; stuck: boolean }) {
  const { person, attended, practiceOk, notes } = row;
  // La nota se escribe con calma: al guardarla se usa lo que esté marcado en ese momento.
  const latest = useRef(row);
  latest.current = row;
  const writeNote = async () => {
    const text = await askText({
      title: `Nota de ${person.name}`,
      label: "Nota",
      hint: "Queda en su expediente. No la ve la persona.",
      initial: notes ?? "",
      multiline: true,
      optional: true,
      confirm: "Guardar nota"
    });
    if (text !== null && text !== (notes ?? "")) {
      markPeople(sessionId, [latest.current], { notes: text || null });
    }
  };
  return (
    <li className={cx(styles.person, !attended && styles.away)}>
      <button type="button" className={styles.who} onClick={() => void writeNote()}>
        <strong>{person.name}</strong>
        <small>
          {person.employeeCode ? <span>{person.employeeCode}</span> : null}
          {stuck ? (
            <span className={styles.stuck}>
              <CloudOff aria-hidden />
              En este teléfono
            </span>
          ) : (
            <span>
              <NotebookPen aria-hidden />
              Nota
            </span>
          )}
        </small>
        {notes ? <span className={styles.noteText}>{notes}</span> : null}
      </button>
      <Pair
        className={styles.attendance}
        label={`Asistencia de ${person.name}`}
        value={attended}
        yes={["Asistió", Check]}
        no={["Faltó", X]}
        clearable={!closed}
        onChange={(next) => markPeople(sessionId, [row], { attended: next })}
      />
      <Pair
        className={styles.practiceMarks}
        label={`Práctica de ${person.name}`}
        value={practiceOk}
        yes={["Aprobó", Check]}
        no={["No aprobó", X]}
        clearable
        disabled={!attended}
        onChange={(next) => markPeople(sessionId, [row], { practiceOk: next })}
      />
    </li>
  );
});

/** Sí o no. Tocar otra vez lo que ya está marcado lo quita. */
function Pair({
  label,
  value,
  yes: [yesText, YesIcon],
  no: [noText, NoIcon],
  clearable,
  disabled,
  onChange,
  className
}: {
  label: string;
  value: boolean | null;
  yes: [string, LucideIcon];
  no: [string, LucideIcon];
  clearable: boolean;
  disabled?: boolean;
  onChange: (value: boolean | null) => void;
  className: string | undefined;
}) {
  const press = (next: boolean) => {
    if (value !== next) {
      onChange(next);
    } else if (clearable) {
      onChange(null);
    }
  };
  return (
    <div role="group" aria-label={label} className={cx(styles.pair, className)}>
      <button type="button" className={styles.yes} aria-pressed={value === true} disabled={disabled} onClick={() => press(true)}>
        <YesIcon aria-hidden />
        {yesText}
      </button>
      <button type="button" className={styles.no} aria-pressed={value === false} disabled={disabled} onClick={() => press(false)}>
        <NoIcon aria-hidden />
        {noText}
      </button>
    </div>
  );
}
