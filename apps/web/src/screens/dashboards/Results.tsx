"use client";

/** Qué les cuesta más: los cursos donde más se reprueba y los temas que más fallan. */
import { CalendarPlus } from "lucide-react";
import type { AdminDashboard, TopicScore } from "@/lib/contract";
import { numberText, percentText } from "@/lib/format";
import { Link } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { Button, ChartCard, Empty, Section, TopicBars } from "@/ui";
import styles from "./dashboards.module.css";

type CourseResult = AdminDashboard["courses"][number];

export function Results({ courses, topics, wide }: { courses: CourseResult[]; topics: TopicScore[]; wide: boolean }) {
  const failed = courses.filter((row) => row.failed > 0);
  return failed.length > 0 || topics.length > 0 ? (
    <Section title="Qué les cuesta más">
      <div className={styles.pair}>
        {failed.length > 0 ? (
          <FailedCourses rows={failed.slice(0, wide ? 8 : 5)} all={courses} />
        ) : (
          <Empty title="Nadie ha reprobado">En los últimos seis meses todos los exámenes se aprobaron.</Empty>
        )}
        {topics.length > 0 ? <WeakTopics topics={topics} shown={wide ? 5 : 4} /> : null}
      </div>
    </Section>
  ) : null;
}

function FailedCourses({ rows, all }: { rows: CourseResult[]; all: CourseResult[] }) {
  const most = Math.max(...rows.map((row) => row.failed));
  return (
    <ChartCard
      title="Cursos con más reprobados"
      lead="Exámenes reprobados en los últimos seis meses"
      table={{
        head: ["Curso", "Reprobados", "Calificación promedio", "Cumplimiento"],
        rows: all.map(({ course, failed, averageScore, compliance }) => [
          course.title,
          numberText(failed),
          percentText(averageScore),
          percentText(compliance.percent)
        ])
      }}
    >
      <ul className={styles.bars}>
        {rows.map(({ course, failed }) => (
          <li key={course.id}>
            <Link href={`/gestion/cursos/${course.id}`}>
              <span>{course.title}</span>
              <strong>{numberText(failed)}</strong>
              <i style={{ width: `${(failed / most) * 100}%` }} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}

/** El mínimo que pone la app en un examen nuevo, y contra el que se comparan los temas. */
const PASSING = 80;

export function WeakTopics({ topics, shown }: { topics: TopicScore[]; shown: number }) {
  const me = useMe();
  return (
    <ChartCard
      title="Temas que más fallan"
      lead={`Respuestas correctas en los últimos seis meses. La raya marca ${percentText(PASSING)}.`}
      table={{
        head: ["Tema", "Aciertos", "Preguntas", "Porcentaje"],
        rows: topics.map(({ topic, correct, total, percent }) => [topic, numberText(correct), numberText(total), percentText(percent)])
      }}
    >
      <TopicBars topics={topics} passing={PASSING} max={shown} />
      {can(me, "TRAINING_RELEASE") && topics.some(({ percent }) => percent < PASSING) ? (
        <Button wide icon={CalendarPlus} href="/gestion/sesiones/nueva">
          Programar una capacitación
        </Button>
      ) : null}
    </ChartCard>
  );
}
