"use client";

/** Antes de cerrar: a cuántos se les registra, a cuántos se les asigna el curso y quién queda como que faltó. */
import { CalendarClock, CircleCheck, Hammer, Plus, UserCheck, UserX, type LucideIcon } from "lucide-react";
import { api } from "@/lib/api";
import type { CourseOption, SessionDetail } from "@/lib/contract";
import { fill, refresh, useAction, useApi } from "@/lib/data";
import { plural } from "@/lib/format";
import { sessionPath } from "@/lib/roll-call";
import { refreshAssignments } from "@/parts/assign";
import { Button, Dialog, Problem, Soft, Stack } from "@/ui";
import type { Attendance } from "./attendance";
import styles from "./operations.module.css";
import { onDay } from "./words";

const few = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** Qué cambia al cerrarla, en el orden en que importa. Lo que no aplica no sale. */
function effects(session: SessionDetail, rows: Attendance[], dueDays: number | null): Array<[LucideIcon, string]> {
  const { course } = session;
  const present = rows.filter((row) => row.attended);
  const unmarked = rows.filter((row) => row.attended === null).length;
  const absent = rows.length - present.length;
  const accredited = present.filter((row) => row.training?.status === "COMPLETED").length;
  const counted = present.length - accredited;
  const assigned = present.filter((row) => row.training === null).length;
  // Les empieza a correr el plazo: esperaban esta capacitación, no tenían el curso o se les venció.
  const starting = present.filter((row) => !row.training || row.training.status === "WAITING_SESSION" || row.training.status === "EXPIRED").length;
  const failed = present.filter((row) => row.practiceOk === false).length;
  const lines: Array<[LucideIcon, string] | false> = [
    course
      ? counted > 0 && [UserCheck, `A ${plural(counted, "persona", "personas")} se ${few(counted, "le", "les")} registra la capacitación de ${course.title}.`]
      : present.length > 0 && [UserCheck, `Queda en el expediente de ${plural(present.length, "persona", "personas")} que ${few(present.length, "asistió", "asistieron")}.`],
    course !== null && assigned > 0 && [Plus, `${assigned === counted ? few(assigned, "No tenía el curso: se le", "No tenían el curso: se les") : `${assigned} de ellas no ${few(assigned, "tenía el curso: se le", "tenían el curso: se les")}`} asigna.`],
    course !== null &&
      starting > 0 &&
      dueDays !== null && [CalendarClock, `${few(starting, "Una empieza", `${starting} empiezan`)} su plazo de ${plural(dueDays, "día", "días")} para acreditarlo. Cuenta desde ${onDay(session.startsAt)}.`],
    course !== null && accredited > 0 && [CircleCheck, `${accredited} ya lo ${few(accredited, "tenía acreditado y se queda", "tenían acreditado y se quedan")} como ${few(accredited, "está", "están")}.`],
    absent > 0 && [
      UserX,
      `${plural(absent, "persona queda", "personas quedan")} como que ${few(absent, "faltó", "faltaron")}${unmarked === 0 ? "" : unmarked === absent ? ", porque no se marcaron" : `. De ellas, ${unmarked} sin marcar`}.`
    ],
    course !== null && failed > 0 && [Hammer, `${failed} no ${few(failed, "aprobó", "aprobaron")} la práctica. Aun así se ${few(failed, "le", "les")} registra la capacitación.`]
  ];
  return lines.filter((line): line is [LucideIcon, string] => line !== false);
}

export function CloseDialog({
  session,
  rows,
  onClose,
  onClosed
}: {
  session: SessionDetail;
  rows: Attendance[];
  onClose: () => void;
  onClosed: () => void;
}) {
  const { id, course } = session;
  const options = useApi<CourseOption[]>(course ? "/admin/courses/options" : null, { give: 1 });
  const dueDays = options.data?.find((option) => option.id === course?.id)?.dueDays ?? null;
  const present = rows.filter((row) => row.attended).length;
  const close = useAction(() => api.post<SessionDetail>(`${sessionPath(id)}/close`), {
    inline: true,
    ok: `Capacitación cerrada. ${few(present, "Asistió 1 persona", `Asistieron ${present} personas`)}.`,
    onDone: (saved) => {
      fill(sessionPath(id), saved);
      refresh("/sessions?");
      refreshAssignments();
      onClosed();
    }
  });
  return (
    <Dialog
      open
      title={`¿Cerrar ${session.title}?`}
      lead="Esto es lo que va a pasar:"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Todavía no</Button>
          <Button variant="primary" busy={close.busy} onClick={() => void close.run()}>
            Cerrar capacitación
          </Button>
        </>
      }
    >
      <Stack gap={4}>
        <ul className={styles.effects}>
          {effects(session, rows, dueDays).map(([Icon, text]) => (
            <li key={text}>
              <Icon aria-hidden />
              <span>{text}</span>
            </li>
          ))}
        </ul>
        <Soft small>Si después ves un error, todavía puedes corregir quién asistió.</Soft>
        <Problem
          of={close.problem}
          action={
            close.problem?.code === "COURSE_NOT_PUBLISHED" ? (
              <Button size="sm" href={`/gestion/sesiones/nueva?sesion=${id}`}>
                Cambiar el curso
              </Button>
            ) : null
          }
        />
      </Stack>
    </Dialog>
  );
}
