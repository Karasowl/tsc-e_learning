"use client";

/**
 * Lo que se ve cuando ya no se contesta: se está entregando, se acabó el tiempo, falta señal, o
 * el intento se anuló. Aquí nadie debe quedarse con la duda de qué pasó con sus respuestas.
 */
import { Ban, CloudOff, LoaderCircle, RotateCw, Timer, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { clockText } from "@/lib/format";
import { Button } from "@/ui";
import { useHere } from "../account/here";
import type { Sheet } from "./sheet";
import styles from "./take.module.css";

export function Closing({ sheet }: { sheet: Sheet }) {
  const { paper, problem, timeUp, ending } = sheet.use();
  const seconds = sheet.useSecondsLeft();
  const here = useHere();
  if (ending && ending !== "closed") {
    return (
      <Panel
        icon={Ban}
        title={ending.code === "VOIDED" ? "Este intento se anuló" : "Este intento ya no existe"}
        actions={
          <Button variant="primary" size="lg" wide href={`/examen/${paper.quizId}`} replace>
            Volver al examen
          </Button>
        }
      >
        <p>{ending.message}</p>
      </Panel>
    );
  }
  if (!problem || ending) {
    return (
      <Panel icon={timeUp ? Timer : LoaderCircle} busy={!timeUp} title={timeUp ? "Se acabó el tiempo" : "Entregando tu examen"}>
        <p>{timeUp ? "Estamos entregando tu examen con lo que contestaste. Enseguida ves tu resultado." : "Son unos segundos. Enseguida ves tu resultado."}</p>
      </Panel>
    );
  }
  const retry = (
    <Button variant="primary" size="lg" wide icon={RotateCw} onClick={sheet.tryNow}>
      Intentar ahora
    </Button>
  );
  if (timeUp) {
    return (
      <Panel icon={CloudOff} title="Se acabó el tiempo y no hay señal" actions={retry}>
        <p>Lo que ya se había guardado cuenta para tu calificación.</p>
        <p>
          <strong>No cierres la app.</strong> Tu examen se entrega solo en cuanto vuelva la señal, y ahí mismo ves tu resultado.
        </p>
      </Panel>
    );
  }
  return (
    <Panel
      icon={CloudOff}
      title="Falta señal para entregar"
      actions={
        <>
          {retry}
          <Button size="lg" wide onClick={sheet.resume}>
            Seguir contestando
          </Button>
        </>
      }
    >
      <p>
        Tus respuestas están guardadas en {here}. <strong>No cierres la app</strong>: se entregan solas en cuanto vuelva la señal.
      </p>
      {seconds === null ? null : (
        <p>
          Acércate a donde haya señal antes de que se acabe el tiempo. {paper.hideTimer ? null : `Te quedan ${clockText(seconds)}.`}
        </p>
      )}
    </Panel>
  );
}

function Panel({ icon: Icon, busy, title, children, actions }: { icon: LucideIcon; busy?: boolean; title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className={styles.closing}>
      <span className={styles.closingIcon}>
        <Icon aria-hidden className={busy ? styles.spin : undefined} />
      </span>
      <div role="status" className={styles.closingText}>
        <h1>{title}</h1>
        {children}
      </div>
      {actions ? <div className={styles.closingActions}>{actions}</div> : null}
    </div>
  );
}
