"use client";

/** Qué dicen del curso y de quien lo dio. Nunca se sabe quién contestó. */
import { useState } from "react";
import { MessageSquareQuote, Star } from "lucide-react";
import type { CourseDetail, CourseEditor, OrgSettings, SurveySummary } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { percentText, plural } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Button, Card, Empty, Loaded, Meter, Section, Soft, Stack, Strong } from "@/ui";
import { ratingText } from "../people/staff/SurveyResults";
import styles from "./course-tabs.module.css";

export function CourseOpinions({ course }: { course: CourseEditor }) {
  const me = useMe();
  // Lo que contestan sobre un instructor lo ven él y quien administra instructores.
  const allowed = can(me, "INSTRUCTORS_MANAGE") || course.teacher?.id === me.id;
  const stars = useApi<CourseDetail>(`/courses/${course.id}`);
  const surveys = useApi<SurveySummary[]>(allowed ? "/surveys/summary" : null, { courseId: course.id });
  const { average = null, count = 0 } = stars.data?.review ?? {};
  if (!allowed && average === null) {
    return null;
  }
  return (
    <Section title="Qué dicen del curso" lead="Contestan al terminar. Nadie ve quién dijo qué.">
      <Stack gap={3}>
        {average !== null ? (
          <Card>
            <Meter label="Le ponen al curso" value={average * 20} tone="blue" text={ratingText(average)} detail={plural(count, "opinión", "opiniones")} />
          </Card>
        ) : null}
        {allowed ? (
          <Loaded
            of={surveys}
            empty={(all) =>
              all.length === 0 && (
                <Empty icon={Star} title="Todavía no contestan la encuesta">
                  {course.surveyMode === "NEVER" ? "Este curso no la manda. Se prende en Reglas." : "Al terminar el examen les pregunta cómo estuvo el curso y quien lo dio."}
                </Empty>
              )
            }
          >
            {(all) => all.map((one) => <Answers key={one.instructor.id} of={one} />)}
          </Loaded>
        ) : null}
      </Stack>
    </Section>
  );
}

const SHOWN = 4;

function Answers({ of: { instructor, responses, hidden, average, questions } }: { of: SurveySummary }) {
  const [all, setAll] = useState(false);
  const own = useMe().id === instructor.id;
  const settings = useApi<OrgSettings>(hidden ? "/settings" : null);
  const minimum = settings.data?.surveys.minResponses;
  // Lo mismo dicho con las mismas palabras no se repite.
  const comments = [...new Set(questions.flatMap((question) => question.comments))];
  return (
    <Card>
      <Stack gap={5}>
        <div>
          <h3>Con {instructor.name}</h3>
          {/* A quien imparte no se le dice cuántas van: sabría quién acaba de contestar. */}
          {responses === 0 ? null : (
            <Soft>
              {plural(responses, "respuesta", "respuestas")}
              {average === null ? null : (
                <>
                  , promedio de <Strong>{ratingText(average)}</Strong>
                </>
              )}
              {own ? ". Se suman por grupos, para que no se adivine quién contestó." : null}
            </Soft>
          )}
        </div>
        {hidden ? (
          <p>{minimum ? `Los resultados salen cuando haya ${minimum} respuestas` : "Los resultados salen cuando haya más respuestas"}. Con menos se podría adivinar quién contestó.</p>
        ) : null}
        {questions
          .filter((question) => question.average !== null || question.yesPercent !== null)
          .map(({ id, prompt, average: score, yesPercent }) => (
            <Meter
              key={id}
              label={prompt}
              tone="blue"
              value={score === null ? yesPercent : score * 20}
              text={score === null ? `${percentText(yesPercent)} dijo que sí` : ratingText(score)}
            />
          ))}
        {comments.length > 0 ? (
          <Stack gap={3}>
            <h4 className={styles.quotesTitle}>
              <MessageSquareQuote aria-hidden />
              Lo que escribieron
            </h4>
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
      </Stack>
    </Card>
  );
}
