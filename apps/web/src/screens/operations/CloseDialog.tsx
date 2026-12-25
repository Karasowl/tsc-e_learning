"use client";

/** Antes de cerrar: a cuántos se les registra, a cuántos se les asigna el curso y quién queda como que faltó. */
import { CalendarClock, CircleCheck, CirclePlay, Hammer, Plus, RotateCcw, UserCheck, UserX, type LucideIcon } from "lucide-react";
import { api } from "@/lib/api";
import type { SessionDetail, TrainingStatus } from "@/lib/contract";
import { fill, refresh, useAction } from "@/lib/data";
import { dateBrief, plural } from "@/lib/format";
import { sessionPath } from "@/lib/roll-call";
import { refreshAssignments } from "@/parts/assign";
import { Button, Dialog, Problem, Soft, Stack } from "@/ui";
import type { Attendance } from "./attendance";
import styles from "./operations.module.css";
import { together } from "./words";

const few = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** "Tienen hasta el 22 ene 2027". No todos quedan con la misma fecha: cada quien tiene sus días. */
function limitText(dates: string[]): string {
  const [first, last] = [dates[0], dates.at(-1)].map((date) => (date ? together(dateBrief(date)) : ""));
  return first === last ? `${few(dates.length, "Tiene", "Tienen")} hasta el ${first}.` : `Su fecha límite va del ${first} al ${last}.`;
}

/** Qué cambia al cerrarla, en el orden en que importa. Lo que no aplica no sale. */
function effects({ course }: SessionDetail, rows: Attendance[]): Array<[LucideIcon, string]> {
  const present = rows.filter((row) => row.attended);
  const absent = rows.length - present.length;
  const unmarked = rows.filter((row) => row.attended === null).length;
  const lines: Array<[LucideIcon, string] | false> = [];
  if (course) {
    const having = (status: TrainingStatus) => present.filter(({ training }) => training?.status === status).length;
    const [accredited, expired, paused] = [having("COMPLETED"), having("EXPIRED"), having("SUSPENDED")];
    const counted = present.length - accredited;
    const assigned = present.filter(({ training }) => training === null).length;
    const failed = present.filter(({ practiceOk }) => practiceOk === false).length;
    const dates = present.flatMap(({ dueIfAttends }) => dueIfAttends ?? []).sort();
    lines.push(
      counted > 0 && [UserCheck, `A ${plural(counted, "persona", "personas")} se ${few(counted, "le", "les")} registra la capacitación de ${course.title}.`],
      assigned > 0 && [Plus, `${assigned === counted ? few(assigned, "No tenía el curso: se le", "No tenían el curso: se les") : `${assigned} de ellas no ${few(assigned, "tenía el curso: se le", "tenían el curso: se les")}`} asigna.`],
      expired > 0 && [RotateCcw, `${expired} ${few(expired, "tenía su acreditación vencida: vuelve", "tenían su acreditación vencida: vuelven")} a tomar el curso.`],
      paused > 0 && [CirclePlay, `${paused} lo ${few(paused, "tenía en pausa: lo retoma", "tenían en pausa: lo retoman")}.`],
      dates.length > 0 && [CalendarClock, `${few(dates.length, "Una empieza", `${dates.length} empiezan`)} su plazo para acreditarlo. ${limitText(dates)}`],
      accredited > 0 && [CircleCheck, `${accredited} ya lo ${few(accredited, "tenía acreditado y se queda", "tenían acreditado y se quedan")} como ${few(accredited, "está", "están")}.`],
      failed > 0 && [Hammer, `${failed} no ${few(failed, "aprobó", "aprobaron")} la práctica. Aun así se ${few(failed, "le", "les")} registra la capacitación.`]
    );
  } else if (present.length > 0) {
    lines.push([UserCheck, `Queda en el expediente de ${plural(present.length, "persona", "personas")} que ${few(present.length, "asistió", "asistieron")}.`]);
  }
  if (absent > 0) {
    const why = unmarked === 0 ? "" : unmarked === absent ? ", porque no se marcaron" : `. De ellas, ${unmarked} sin marcar`;
    lines.push([UserX, `${plural(absent, "persona queda", "personas quedan")} como que ${few(absent, "faltó", "faltaron")}${why}.`]);
  }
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
  const { id } = session;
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
          {effects(session, rows).map(([Icon, text]) => (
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
