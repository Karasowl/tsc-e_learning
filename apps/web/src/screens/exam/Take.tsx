"use client";

/**
 * Presentar un examen: abre el intento que la persona tiene empezado, en la pregunta donde iba.
 * Sin ninguno abierto, lleva a su último resultado.
 */
import { useEffect } from "react";
import type { ExamIntro } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { navigate, useParams } from "@/lib/router";
import { Bones, ErrorState, Page, PageHeader } from "@/ui";
import { ExamSheet } from "./ExamSheet";
import styles from "./take.module.css";
import { useOpenSheet } from "./useOpenSheet";

export default function Take() {
  const { quizId } = useParams<"quizId">();
  const intro = useApi<ExamIntro>(`/quizzes/${quizId}/intro`);
  const { sheet, attempt, fresh } = useOpenSheet(quizId, intro);

  const finished = attempt.problem?.code === "FINISHED";
  const closed = finished ? fresh?.openAttemptId : fresh && !fresh.openAttemptId && !sheet ? fresh.lastAttemptId : undefined;
  useEffect(() => {
    if (closed !== undefined) {
      void navigate(closed ? `/resultado/${closed}` : `/examen/${quizId}`, { replace: true });
    }
  }, [closed, quizId]);

  if (sheet) {
    return <ExamSheet key={sheet.id} sheet={sheet} />;
  }
  const failed = intro.problem ? intro : attempt;
  return (
    <div className={styles.waiting}>
      <Page width="narrow">
        <PageHeader title="Tu examen" back={{ href: `/examen/${quizId}`, label: "Antes del examen" }} />
        {failed.problem && !finished ? (
          <ErrorState problem={failed.problem} onRetry={() => void failed.reload()} busy={failed.refreshing} />
        ) : (
          <Bones />
        )}
      </Page>
    </div>
  );
}
