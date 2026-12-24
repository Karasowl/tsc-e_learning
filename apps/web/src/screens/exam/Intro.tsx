"use client";

/**
 * Antes del examen. Según en qué vaya: qué hay que saber para empezar, seguir el que ya tenía
 * abierto, o por qué todavía no se puede y a dónde ir para resolverlo.
 */
import type { ReactNode } from "react";
import type { ExamIntro } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { useParams, useTitle } from "@/lib/router";
import { Bones, ErrorState, Loaded, Page, PageHeader } from "@/ui";
import { Ready } from "./IntroReady";
import { Closed, Resume } from "./IntroStates";
import { useOpenSheet } from "./useOpenSheet";

export default function Intro() {
  const { quizId } = useParams<"quizId">();
  const intro = useApi<ExamIntro>(`/quizzes/${quizId}/intro`);
  const { sheet, attempt, fresh } = useOpenSheet(quizId, intro);
  useTitle(intro.data ? `Examen de ${intro.data.course.title}` : null);

  // Lo que dejó empezado en este teléfono se puede seguir aunque no haya señal.
  if (sheet && (fresh ? fresh.openAttemptId === sheet.id : true)) {
    return <Resume sheet={sheet} />;
  }
  return (
    <Loaded of={intro} loading={<Waiting><Bones /></Waiting>}>
      {(data) => {
        if (data.state === "READY") {
          return <Ready exam={data} reload={intro.reload} />;
        }
        if (data.state !== "IN_PROGRESS") {
          return <Closed exam={data} state={data.state} />;
        }
        return (
          <Waiting>
            {attempt.problem ? <ErrorState problem={attempt.problem} onRetry={() => void intro.reload()} busy={intro.refreshing} /> : <Bones />}
          </Waiting>
        );
      }}
    </Loaded>
  );
}

const Waiting = ({ children }: { children: ReactNode }) => (
  <Page>
    <PageHeader title="Tu examen" />
    {children}
  </Page>
);
