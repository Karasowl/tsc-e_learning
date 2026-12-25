"use client";

/** Cuántos lo acreditaron, dónde se atoran y qué dicen del curso. */
import { ChartNoAxesColumn } from "lucide-react";
import type { CourseEditor, QuizStats, TrainingReport, TrainingStatus } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { minutesText, numberText, percentText, plural } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Button, Card, ComplianceMeter, Empty, IconTile, List, ListItem, Loaded, Section, Soft, Stack, Stat, Stats, Strong, TopicBars, TRAINING } from "@/ui";
import { viewOf } from "../operations/assignment-views";
import { CourseOpinions } from "./CourseOpinions";
import { coursePath, quizPath } from "./course-words";

/** Donde se queda la gente, primero lo que pide hacer algo. */
const STUCK: TrainingStatus[] = ["OVERDUE", "REINFORCEMENT", "WAITING_SESSION", "EXPIRED", "NOT_STARTED", "IN_PROGRESS"];

export function CourseResults({ course }: { course: CourseEditor }) {
  // Cómo va la gente es de quien puede ver expedientes. Los exámenes y las opiniones no dicen de quién son.
  const people = can(useMe(), "PEOPLE_VIEW");
  const report = useApi<TrainingReport>(people ? "/reports/training" : null, { courseId: course.id, pageSize: 1 });
  const nobody = (
    <Empty icon={ChartNoAxesColumn} title="Todavía no lo toma nadie">
      Aquí vas a ver {people ? "cuántos lo acreditan, dónde se atoran, " : ""}qué temas fallan y qué dicen del curso.
    </Empty>
  );
  const rest = (
    <>
      {course.quizzes
        .filter((quiz) => quiz.attempts > 0)
        .map((quiz) => (
          <Exam key={quiz.id} quiz={quiz} />
        ))}
      <CourseOpinions course={course} />
    </>
  );
  if (!people) {
    return course.quizzes.every((quiz) => quiz.attempts === 0) ? nobody : <Stack gap={8}>{rest}</Stack>;
  }
  return (
    <Loaded of={report} empty={({ counts }) => Object.values(counts).every((count) => count === 0) && nobody}>
      {(data) => (
        <Stack gap={8}>
          <Accredited of={data} />
          <Stuck course={course} counts={data.counts} />
          {rest}
        </Stack>
      )}
    </Loaded>
  );
}

function Accredited({ of: { summary } }: { of: TrainingReport }) {
  return (
    <Section title="Cuántos lo acreditaron">
      <Card>
        <ComplianceMeter of={summary} label="Acreditados" noun={["persona", "personas"]} thick />
      </Card>
    </Section>
  );
}

function Stuck({ course, counts }: { course: CourseEditor; counts: TrainingReport["counts"] }) {
  const rows = STUCK.filter((status) => counts[status] > 0);
  return rows.length > 0 ? (
    <Section title="Dónde se atoran">
      <Card flush>
        <List label="Dónde se atoran">
          {rows.map((status) => {
            const { icon, tone } = TRAINING[status];
            const { title, lead } = viewOf({ status, due: "" });
            return (
              <ListItem
                key={status}
                start={<IconTile icon={icon} tone={tone} />}
                title={title}
                detail={lead}
                status={<Strong>{plural(counts[status], "persona", "personas")}</Strong>}
                href={`${coursePath(course.id)}?vista=personas&status=${status}`}
              />
            );
          })}
        </List>
      </Card>
    </Section>
  ) : null;
}

/** Lo esencial. El detalle de cada pregunta está en la pantalla del examen. */
function Exam({ quiz }: { quiz: CourseEditor["quizzes"][number] }) {
  const stats = useApi<QuizStats>(`/admin/quizzes/${quiz.id}/stats`);
  return (
    <Section
      title={quiz.title}
      action={
        <Button size="sm" href={`${quizPath(quiz.id)}?vista=resultados`} aria-label={`Ver qué preguntas fallan en ${quiz.title}`}>
          Ver qué preguntas fallan
        </Button>
      }
    >
      <Loaded of={stats}>
        {({ attempts, passed, averageScore, averageMinutes, topics }) => (
          <Stack gap={3}>
            <Stats>
              <Stat label="Aprueban" value={percentText(attempts ? (passed / attempts) * 100 : null)} hint={`${numberText(passed)} de ${plural(attempts, "intento", "intentos")}`} />
              <Stat label="Promedio" value={percentText(averageScore)} hint={`Se aprueba con ${percentText(quiz.passingPercent)}`} />
              <Stat
                label="Tardan"
                value={averageMinutes === null ? "Sin datos" : minutesText(Math.max(1, Math.round(averageMinutes)))}
                hint={quiz.minutes ? `Tienen ${minutesText(quiz.minutes)}` : "Sin límite de tiempo"}
              />
            </Stats>
            {topics.length > 0 ? (
              <Card>
                <Stack gap={4}>
                  <div>
                    <h3>Los temas que más fallan</h3>
                    <Soft small>La raya marca el mínimo para aprobar.</Soft>
                  </div>
                  <TopicBars topics={topics} passing={quiz.passingPercent} max={5} />
                </Stack>
              </Card>
            ) : null}
          </Stack>
        )}
      </Loaded>
    </Section>
  );
}
