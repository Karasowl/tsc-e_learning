"use client";

/** Lo de arriba del examen: salir, cuántas lleva, si ya se guardó y cuánto tiempo queda. */
import { Check, ChevronDown, CloudOff, Eye, RefreshCw, Timer, TriangleAlert, X } from "lucide-react";
import { useOnline } from "@/lib/connection";
import type { ExamAttempt } from "@/lib/contract";
import { clockText } from "@/lib/format";
import { navigate } from "@/lib/router";
import { cx, IconButton, StepsMeter } from "@/ui";
import { useHere } from "../account/here";
import type { Sheet } from "./sheet";
import styles from "./take.module.css";

export function SheetHead({ sheet, wide, answered, onMap }: { sheet: Sheet; wide: boolean; answered: number; onMap: () => void }) {
  const { paper } = sheet.use();
  const total = paper.questions.length;
  const count = `${answered} de ${total} contestadas`;
  return (
    <header className={styles.head}>
      <div className={styles.headRow}>
        <IconButton icon={X} label="Salir del examen" onClick={() => void navigate(`/examen/${paper.quizId}`, { replace: true })} />
        {wide ? (
          <div className={styles.headTitle}>
            <h1>Examen de {paper.course.title}</h1>
            <span>{count}</span>
          </div>
        ) : (
          <button type="button" className={styles.count} aria-haspopup="dialog" onClick={onMap}>
            <span>
              {count}
              <ChevronDown aria-hidden />
            </span>
            <Saving sheet={sheet} />
          </button>
        )}
        {wide ? <Saving sheet={sheet} /> : null}
        {paper.hideTimer ? null : <Clock sheet={sheet} paper={paper} />}
      </div>
      <div className={styles.meter}>
        <StepsMeter done={answered} total={total} label="Preguntas contestadas" />
      </div>
      {paper.preview ? (
        <p className={styles.preview}>
          <Eye aria-hidden />
          Vista previa. Este intento no cuenta.
        </p>
      ) : null}
    </header>
  );
}

const useNoSignal = (sheet: Sheet) => {
  const { problem } = sheet.use();
  return !useOnline() || problem !== null;
};

/** Guardado o Guardando. Sin señal lo dice la franja de abajo, con todas sus palabras. */
function Saving({ sheet }: { sheet: Sheet }) {
  const { progress } = sheet.use();
  if (useNoSignal(sheet)) {
    return null;
  }
  const pending = Object.values(progress.answers).some((kept) => !kept.sent);
  return (
    <span className={styles.saving}>
      {pending ? <RefreshCw aria-hidden /> : <Check aria-hidden />}
      {pending ? "Guardando" : "Guardado"}
    </span>
  );
}

export function SignalStrip({ sheet }: { sheet: Sheet }) {
  const { kept, paper } = sheet.use();
  const seconds = sheet.useSecondsLeft();
  const here = useHere();
  const noSignal = useNoSignal(sheet);
  // Lo que llega cuando ya se acabó el tiempo no cuenta: hay que decirlo mientras se pueda hacer algo.
  const ending = seconds !== null && seconds <= (paper.hideTimer ? 60 : 300);
  return (
    <div role="status" className={cx(noSignal && styles.strip)}>
      {!noSignal ? null : kept ? (
        <>
          <CloudOff aria-hidden />
          <span>
            {ending
              ? "Sin señal. Acércate a donde haya, para que tus respuestas lleguen antes de que se acabe el tiempo"
              : `Sin señal, tus respuestas están guardadas en ${here}`}
          </span>
        </>
      ) : (
        <>
          <TriangleAlert aria-hidden />
          <span>Sin señal y sin espacio para guardar en {here}. No cierres el examen hasta que vuelva la señal</span>
        </>
      )}
    </div>
  );
}

/** Ámbar en la última parte y rojo al final. En un examen corto, esa parte también es más corta. */
function Clock({ sheet, paper }: { sheet: Sheet; paper: ExamAttempt }) {
  const seconds = sheet.useSecondsLeft();
  if (seconds === null || !paper.dueAt) {
    return null;
  }
  const total = (Date.parse(paper.dueAt) - Date.parse(paper.startedAt)) / 1000;
  const look = seconds <= Math.min(60, total / 10) ? styles.last : seconds <= Math.min(300, total / 4) ? styles.soon : undefined;
  return (
    <span className={cx(styles.clock, look)} role="timer" aria-label={`Tiempo que queda: ${clockText(seconds)}`}>
      <Timer aria-hidden />
      {clockText(seconds)}
    </span>
  );
}
