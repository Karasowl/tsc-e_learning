"use client";

/** La asistencia como se ve en este teléfono: lo que ya está guardado y, encima, lo que se acaba de marcar. */
import { useMemo } from "react";
import type { SessionDetail } from "@/lib/contract";
import { markAttendance, usePendingMarks, type Mark } from "@/lib/roll-call";

export type Attendance = SessionDetail["attendances"][number] & {
  /** Sigue en este teléfono, todavía no se manda. */
  pending: boolean;
};

export function useAttendance({ id, attendances }: SessionDetail): Attendance[] {
  const marks = usePendingMarks(id);
  return useMemo(() => {
    const listed = new Set(attendances.map((item) => item.person.id));
    const late = Object.values(marks).filter((mark) => !listed.has(mark.person.id));
    return [
      ...attendances.map((item) => {
        const mark = marks[item.person.id];
        return mark
          ? { ...item, attended: mark.attended, practiceOk: mark.practiceOk, notes: mark.notes, pending: true }
          : { ...item, pending: false };
      }),
      ...late.map(({ person, attended, practiceOk, notes }) => ({ person, attended, practiceOk, notes, training: null, pending: true }))
    ].sort((a, b) => a.person.name.localeCompare(b.person.name, "es"));
  }, [attendances, marks]);
}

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
