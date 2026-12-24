"use client";

/** Cómo lo evalúa su gente. Es la única pantalla donde el instructor lo ve, por eso sale completo. */
import { useState } from "react";
import type { InstructorDashboard, SurveySummary } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { percentText, plural } from "@/lib/format";
import { useMe } from "@/lib/session";
import { Bones, Button, Card, Empty, Loaded, Meter, Section, Soft, Stack } from "@/ui";
import { ratingText } from "../people/staff/SurveyResults";
import styles from "./dashboards.module.css";

export const Survey = ({ of }: { of: InstructorDashboard["survey"] }) => (
  <Section title="Cómo te evalúan">
    {of ? (
      <Card>
        <Stack gap={5}>
          <div>
            <p className={styles.rating}>
              <strong>{ratingText(of.average)}</strong>
              <Soft>{plural(of.responses, "respuesta", "respuestas")}</Soft>
            </p>
            <Soft small>Tu gente contesta al terminar su examen. Las respuestas se suman por grupos, para que no se adivine quién dijo qué.</Soft>
          </div>
          <Answers />
        </Stack>
      </Card>
    ) : (
      <Empty title="Todavía faltan respuestas">
        Al terminar un examen, a veces sale una evaluación corta sobre quien dio el curso. Con pocas se podría adivinar quién contestó, así que salen cuando haya más.
      </Empty>
    )}
  </Section>
);

/** Se pide aparte: si esto falla, lo demás del tablero sigue ahí. */
function Answers() {
  const summary = useApi<SurveySummary[]>("/surveys/summary", { instructorId: useMe().id });
  return (
    <Loaded of={summary} loading={<Bones rows={3} height={44} />}>
      {([own]) => (own && !own.hidden ? <Questions of={own} /> : null)}
    </Loaded>
  );
}

const SHOWN = 3;

function Questions({ of: { questions } }: { of: SurveySummary }) {
  const [all, setAll] = useState(false);
  const rated = questions.filter((question) => question.average !== null || question.yesPercent !== null);
  // Lo mismo dicho con las mismas palabras no se repite.
  const comments = [...new Set(questions.flatMap((question) => question.comments))];
  return (
    <>
      {rated.map(({ id, prompt, average, yesPercent }) => (
        <Meter
          key={id}
          label={prompt}
          tone="blue"
          value={average === null ? yesPercent : average * 20}
          text={average === null ? `${percentText(yesPercent)} dijo que sí` : ratingText(average)}
        />
      ))}
      {comments.length > 0 ? (
        <Stack gap={3}>
          <h3>Lo que te escribieron</h3>
          <ul className={styles.quotes}>
            {(all ? comments : comments.slice(0, SHOWN)).map((comment) => (
              <li key={comment}>{comment}</li>
            ))}
          </ul>
          {comments.length > SHOWN ? (
            <Button size="sm" onClick={() => setAll(!all)}>
              {all ? "Ver menos" : `Ver los ${comments.length} comentarios`}
            </Button>
          ) : null}
        </Stack>
      ) : null}
    </>
  );
}
