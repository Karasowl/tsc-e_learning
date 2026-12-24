"use client";

/** El examen que ya empezó, y los que por ahora no se pueden presentar. */
import { useEffect } from "react";
import { ArrowRight } from "lucide-react";
import type { CourseDetail, ExamIntro } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { clockText, percentText, plural } from "@/lib/format";
import { Bones, Button, Buttons, Card, EXAM, Facts, IconTile, Page, PageHeader, Stack } from "@/ui";
import styles from "./intro.module.css";
import { answeredCount, type Sheet } from "./sheet";
import { CLOSED_TITLE, wayOut, type ClosedState } from "./ways";

/** Tiene uno abierto: cuánto lleva, cuánto le queda y seguir. */
export function Resume({ sheet }: { sheet: Sheet }) {
  const { paper, progress, timeUp } = sheet.use();
  const seconds = sheet.useSecondsLeft();
  // El reloj sigue aunque esté en esta pantalla, y lo que falte de mandar se manda.
  useEffect(() => sheet.run(), [sheet]);
  const delivering = progress.handedIn || timeUp;
  const { course, preview, questions } = paper;
  return (
    <Page width="narrow">
      <PageHeader
        title={delivering ? "Tu examen se está entregando" : "Tienes un examen empezado"}
        back={{ href: preview ? `/gestion/examenes/${paper.quizId}` : `/cursos/${course.id}`, label: "Regresar" }}
        lead={`Examen de ${course.title}`}
      />
      <Card roomy>
        <Stack gap={5}>
          <p className={styles.what}>
            {delivering
              ? `${timeUp ? "Se acabó el tiempo. " : ""}En cuanto haya señal se entrega solo.`
              : `Tus respuestas están guardadas. ${seconds === null ? "Sigue donde te quedaste." : "Sigue donde te quedaste, el tiempo está corriendo."}`}
          </p>
          <Facts
            items={[
              ["Contestadas", `${answeredCount(paper, progress.answers)} de ${plural(questions.length, "pregunta", "preguntas")}`],
              delivering || seconds === null || paper.hideTimer ? null : ["Tiempo que te queda", <span key="time" className="mono">{clockText(seconds)}</span>]
            ]}
          />
          <Button variant="primary" size="lg" wide iconEnd={ArrowRight} href={`/examen/${paper.quizId}/presentar`} replace>
            {delivering ? "Ver cómo va" : "Seguir mi examen"}
          </Button>
        </Stack>
      </Card>
    </Page>
  );
}

/** Por ahora no se puede: por qué, y a dónde ir para resolverlo. */
export function Closed({ exam, state }: { exam: ExamIntro; state: ClosedState }) {
  const { course, preview, stateText, passingPercent, bestScore } = exam;
  const { icon, tone } = EXAM[state];
  return (
    <Page width="narrow">
      <PageHeader
        title={CLOSED_TITLE[state]}
        back={{ href: preview ? `/gestion/examenes/${exam.id}` : `/cursos/${course.id}`, label: "Regresar" }}
        lead={`Examen de ${course.title}`}
      />
      <Card roomy>
        <Stack gap={5}>
          <div className={styles.why}>
            <IconTile icon={icon} tone={tone} />
            <p className={styles.what}>{stateText}</p>
          </div>
          {bestScore === null || state === "PASSED" ? null : (
            <Facts
              items={[
                ["Lo más alto que has sacado", percentText(bestScore)],
                ["Para aprobar", percentText(passingPercent)]
              ]}
            />
          )}
          {preview ? (
            <Button variant="primary" href={`/gestion/examenes/${exam.id}`}>
              Ir a armar el examen
            </Button>
          ) : (
            <Ways exam={exam} state={state} />
          )}
        </Stack>
      </Card>
    </Page>
  );
}

/** A dónde ir para resolverlo, y su último resultado si ya lo había presentado. */
function Ways({ exam: { course, lastAttemptId }, state }: { exam: ExamIntro; state: ClosedState }) {
  const detail = useApi<CourseDetail>(`/courses/${course.id}`);
  const result = lastAttemptId ? `/resultado/${lastAttemptId}` : null;
  if (state === "PASSED" && result) {
    return (
      <Button variant="primary" href={result}>
        Ver mi resultado
      </Button>
    );
  }
  if (!detail.data && !detail.problem) {
    return <Bones rows={1} height={48} />;
  }
  const { label, href } = wayOut(detail.data, course.id);
  return (
    <Buttons stack>
      <Button variant="primary" href={href}>
        {label}
      </Button>
      {result ? <Button href={result}>Ver mi resultado</Button> : null}
    </Buttons>
  );
}
