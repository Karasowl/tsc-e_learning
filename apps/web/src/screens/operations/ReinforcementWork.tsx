"use client";

/** Lo que hay que repasar con la persona: temas, preguntas, clases y cómo le ha ido antes. */
import { BookOpen, CircleCheck, FileClock, FileX, Hammer } from "lucide-react";
import type { AttemptRow, ReinforcementDetail } from "@/lib/contract";
import { dateShort, dateTime, listText, percentText, plural, scoreText } from "@/lib/format";
import { QuestionResult } from "@/parts/question";
import { AttemptPill, Card, IconTile, List, ListItem, METHOD_LABEL, Section, Stack, TopicBars } from "@/ui";
import { lessonPath } from "../learn/progress";
import styles from "./operations.module.css";

export function ReinforcementWork({ item, own }: { item: ReinforcementDetail; own: boolean }) {
  const { course, topics, wrongQuestions, lessons, history, previous, scorePercent, passingPercent, attempts } = item;
  const score = scorePercent === null ? "" : `${own ? "Sacaste" : "Sacó"} ${percentText(scorePercent)} y `;
  const when = `${own ? "Reprobaste" : "Reprobó"} el ${dateShort(item.createdAt)}${attempts > 1 ? `, en su intento ${attempts}` : ""}.`;
  return (
    <div className={styles.main}>
      <Stack gap={8}>
        <Section title={own ? "Qué temas fallaste" : "Qué temas falló"} lead={`${score}${score ? "el" : "El"} mínimo es ${percentText(passingPercent)}. ${when}`}>
          {topics.length > 0 ? (
            <Card>
              <TopicBars topics={topics} passing={passingPercent} />
            </Card>
          ) : null}
        </Section>
        {wrongQuestions.length > 0 ? (
          <Section title="Lo que contestó mal" count={wrongQuestions.length} lead="Repásenlo una por una: qué contestó, qué era lo correcto y por qué.">
            <Card flush>
              <div className={styles.lines}>
                {wrongQuestions.map((question, index) => (
                  <QuestionResult key={index} number={index + 1} question={{ ...question, correct: false }} />
                ))}
              </div>
            </Card>
          </Section>
        ) : null}
        {lessons.length > 0 ? (
          <Section title="Clases que conviene repasar" count={lessons.length}>
            <Card flush>
              <List label="Clases que conviene repasar">
                {lessons.map((lesson) => (
                  <ListItem
                    key={lesson.id}
                    start={<IconTile icon={BookOpen} tone="red" />}
                    title={lesson.title}
                    href={lessonPath(course.id, lesson.id, !own)}
                  />
                ))}
              </List>
            </Card>
          </Section>
        ) : null}
        {history.length > 0 ? (
          <Section title={own ? "Tus intentos" : "Sus intentos"} count={history.length}>
            <Card flush>
              <List label="Intentos">
                {history.map((attempt) => (
                  <Attempt key={attempt.id} attempt={attempt} own={own} />
                ))}
              </List>
            </Card>
          </Section>
        ) : null}
        {previous.length > 0 ? (
          <Section title="Refuerzos anteriores" count={previous.length}>
            <Card flush>
              <List label="Refuerzos anteriores">
                {previous.map((past) => (
                  <ListItem
                    key={past.id}
                    start={<IconTile icon={Hammer} />}
                    title={[dateShort(past.resolvedAt), past.resolvedByName].filter(Boolean).join(", con ")}
                    detail={[past.method && METHOD_LABEL[past.method], past.notes].filter(Boolean).join(". ")}
                    href={`/gestion/refuerzos/${past.id}`}
                  />
                ))}
              </List>
            </Card>
          </Section>
        ) : null}
      </Stack>
    </div>
  );
}

const ICON = {
  IN_PROGRESS: [FileClock, "neutral"],
  PASSED: [CircleCheck, "ok"],
  FAILED: [FileX, "bad"],
  VOIDED: [FileX, "neutral"]
} as const;

function Attempt({ attempt, own }: { attempt: AttemptRow; own: boolean }) {
  const [icon, tone] = ICON[attempt.status];
  const weak = attempt.topics.filter((topic) => topic.percent < attempt.passingPercent).map((topic) => topic.topic);
  const facts = [
    weak.length > 0 && `Por reforzar: ${listText(weak, 2)}`,
    attempt.timedOut && "Se le acabó el tiempo",
    attempt.leftCount > 0 && `Salió del examen ${plural(attempt.leftCount, "vez", "veces")}`
  ];
  return (
    <ListItem
      start={<IconTile icon={icon} tone={tone} />}
      title={dateTime(attempt.submittedAt ?? attempt.startedAt)}
      detail={facts.filter(Boolean).join(" · ")}
      status={<AttemptPill of={attempt.status} />}
      end={<span className={styles.big}>{scoreText(attempt.scorePercent)}</span>}
      href={attempt.status === "IN_PROGRESS" ? null : own ? `/resultado/${attempt.id}` : `/gestion/intentos/${attempt.id}`}
    />
  );
}
