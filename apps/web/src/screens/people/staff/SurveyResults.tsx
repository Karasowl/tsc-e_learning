"use client";

/** Cómo evalúan a un instructor quienes tomaron su curso. Nunca se sabe quién contestó. */
import { useState } from "react";
import { MessageSquareQuote, Star } from "lucide-react";
import type { OrgSettings, SurveySummary } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { numberText, percentText, plural } from "@/lib/format";
import { Button, Card, Empty, Loaded, Meter, Section, Stack, Stat, Stats } from "@/ui";
import styles from "./staff.module.css";

/** De 1 a 5, con un decimal: "4.6 de 5" */
export const ratingText = (average: number) => `${average.toFixed(1)} de 5`;

const SHOWN = 6;

export function SurveyResults({ instructorId }: { instructorId: string }) {
  const summary = useApi<SurveySummary[]>("/surveys/summary", { instructorId });
  return (
    <Loaded
      of={summary}
      empty={([own]) =>
        !own && (
          <Empty icon={Star} title="Todavía no hay evaluaciones">
            Al terminar un examen, a veces salen unas preguntas cortas sobre quien dio el curso. Lo que contesten se junta aquí.
          </Empty>
        )
      }
    >
      {([own]) => (own!.hidden ? <Waiting responses={own!.responses} /> : <Results of={own!} />)}
    </Loaded>
  );
}

function Waiting({ responses }: { responses: number }) {
  const settings = useApi<OrgSettings>("/settings");
  const minimum = settings.data?.surveys.minResponses;
  return (
    <Empty icon={Star} title={`${responses === 1 ? "Va" : "Van"} ${plural(responses, "respuesta", "respuestas")}`}>
      {minimum ? `Los resultados salen cuando haya ${minimum}` : "Los resultados salen cuando haya más"}. Con menos se podría adivinar quién contestó.
    </Empty>
  );
}

function Results({ of: { average, responses, questions, byMonth } }: { of: SurveySummary }) {
  const rated = questions.filter((question) => question.kind !== "TEXT");
  const written = questions.filter((question) => question.comments.length > 0);
  return (
    <Stack gap={6}>
      <Stats>
        <Stat label="Calificación" value={average === null ? "Faltan respuestas" : ratingText(average)} hint="Promedio de lo que se contesta del 1 al 5" />
        <Stat label="Respuestas" value={numberText(responses)} hint="Nadie ve quién contestó" />
      </Stats>
      {rated.length > 0 ? (
        <Section title="Pregunta por pregunta">
          <Card>
            <Stack gap={5}>
              {rated.map(({ id, prompt, kind, average: score, yesPercent }) => (
                <Meter
                  key={id}
                  label={prompt}
                  tone="blue"
                  value={kind === "RATING" ? score && score * 20 : yesPercent}
                  text={score !== null ? ratingText(score) : yesPercent !== null ? `${percentText(yesPercent)} dijo que sí` : "Faltan respuestas"}
                />
              ))}
            </Stack>
          </Card>
        </Section>
      ) : null}
      {byMonth.length > 1 ? (
        <Section title="Mes con mes">
          <Card>
            <Stack gap={5}>
              {byMonth.map((month) => (
                <Meter
                  key={month.month}
                  label={monthText(month.month)}
                  tone="blue"
                  value={month.average * 20}
                  text={ratingText(month.average)}
                  detail={plural(month.responses, "respuesta", "respuestas")}
                />
              ))}
            </Stack>
          </Card>
        </Section>
      ) : null}
      {written.map((question) => (
        <Comments key={question.id} prompt={question.prompt} comments={question.comments} />
      ))}
    </Stack>
  );
}

function Comments({ prompt, comments }: { prompt: string; comments: string[] }) {
  const [all, setAll] = useState(false);
  return (
    <Section title={prompt} icon={MessageSquareQuote} count={comments.length}>
      <Card>
        <Stack gap={4}>
          <ul className={styles.comments}>
            {(all ? comments : comments.slice(0, SHOWN)).map((comment, index) => (
              <li key={index}>{comment}</li>
            ))}
          </ul>
          {comments.length > SHOWN ? (
            <Button size="sm" onClick={() => setAll(!all)}>
              {all ? "Ver menos" : `Ver los ${comments.length}`}
            </Button>
          ) : null}
        </Stack>
      </Card>
    </Section>
  );
}

const MONTH = new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" });
function monthText(month: string) {
  const text = MONTH.format(new Date(`${month}-15T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
}
