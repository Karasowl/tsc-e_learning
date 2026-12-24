"use client";

/** La asistencia como se ve en este teléfono: lo que ya está guardado y, encima, lo que se acaba de marcar. */
import { useMemo } from "react";
import type { Me, PersonRef, SessionDetail } from "@/lib/contract";
import { markAttendance, usePendingMarks, type Mark } from "@/lib/roll-call";
import { isAdmin } from "@/lib/session";

export type Attendance = SessionDetail["attendances"][number] & {
  /** Sigue en este teléfono, todavía no se manda. */
  pending: boolean;
  /** Se mandó y no se aceptó. */
  refused: boolean;
};

/** Al pasar lista también se ve lo que no se aceptó, para resolverlo. Fuera de ahí, solo lo que cuenta. */
export function useAttendance({ id, attendances }: SessionDetail, rolling: boolean): Attendance[] {
  const marks = usePendingMarks(id);
  return useMemo(() => {
    const shown = new Map(Object.entries(marks).filter(([, mark]) => rolling || mark.problem === undefined));
    const listed = new Set(attendances.map((item) => item.person.id));
    const late = [...shown.values()].filter((mark) => !listed.has(mark.person.id));
    return [
      ...attendances.map((item) => {
        const mark = shown.get(item.person.id);
        return mark
          ? { ...item, attended: mark.attended, practiceOk: mark.practiceOk, notes: mark.notes, pending: true, refused: mark.problem !== undefined }
          : { ...item, pending: false, refused: false };
      }),
      ...late.map(({ person, attended, practiceOk, notes, problem }) => ({
        person,
        attended,
        practiceOk,
        notes,
        training: null,
        dueIfAttends: null,
        pending: true,
        refused: problem !== undefined
      }))
    ].sort((a, b) => a.person.name.localeCompare(b.person.name, "es"));
  }, [attendances, marks, rolling]);
}

/**
 * A quién le toca cerrarla, si no es a quien la está viendo. Con curso, la cierra quien la imparte,
 * porque su firma sale en las constancias. Administración cierra cualquiera.
 */
export const closerOf = ({ course, instructor }: SessionDetail, me: Me): PersonRef | null =>
  course && instructor && instructor.id !== me.id && !isAdmin(me) ? instructor : null;

type Change = Partial<Pick<Mark, "attended" | "practiceOk" | "notes">>;

/** Cambia a una o a varias personas. Quien no asistió no hizo la práctica. */
export function markPeople(sessionId: string, rows: ReadonlyArray<Pick<Attendance, "person" | "attended" | "practiceOk" | "notes">>, change: Change = {}) {
  markAttendance(
    sessionId,
    rows.map(({ person, attended, practiceOk, notes }) => {
      const mark = { person, attended, practiceOk, notes, ...change };
      return mark.attended ? mark : { ...mark, practiceOk: null };
    })
  );
}
