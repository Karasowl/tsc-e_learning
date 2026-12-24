"use client";

/** Para quien quiera saber más: los temas, qué clases repasar y qué contestó. */
import { useState } from "react";
import { BookOpen } from "lucide-react";
import type { CourseDetail, ExamResult, LessonItem } from "@/lib/contract";
import { minutesText, normalize } from "@/lib/format";
import { QuestionResult } from "@/parts/question";
import { Button, Card, IconTile, List, ListItem, Row, Section, Segments, Stack, TopicBars } from "@/ui";
import { lessonPath, lessonsOf } from "../learn/progress";
import { dots, LESSON_KIND } from "../learn/words";
import styles from "./result.module.css";

export function Topics({ result: { topics, passingPercent, passed, scorePercent }, mine }: { result: ExamResult; mine: boolean }) {
  return topics.length === 0 || scorePercent === 100 ? null : (
    <Section title={`Cómo ${mine ? "te" : "le"} fue por tema`} lead={passed ? null : "De lo más flojo a lo mejor. La marca es el mínimo para aprobar."}>
      <Card>
        <TopicBars topics={topics} passing={passingPercent} />
      </Card>
    </Section>
  );
}

/** Las palabras de un título, sin acentos y recortadas: "Extintores" y "extintor" son la misma. */
const wordsOf = (text: string) =>
  normalize(text)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 3)
    .map((word) => word.slice(0, 5));

/** Las clases que hablan de lo que falló: comparten alguna palabra con el nombre del tema. */
export function lessonsFor({ topics, passingPercent }: ExamResult, course: CourseDetail | undefined): LessonItem[] {
  const weak = new Set(topics.filter((topic) => topic.percent < passingPercent).flatMap((topic) => wordsOf(topic.topic)));
  return course ? lessonsOf(course).filter((lesson) => !lesson.locked && wordsOf(lesson.title).some((word) => weak.has(word))) : [];
}

export function Lessons({ courseId, lessons }: { courseId: string; lessons: LessonItem[] }) {
  return lessons.length === 0 ? null : (
    <Section title={lessons.length === 1 ? "La clase que te conviene repasar" : "Las clases que te conviene repasar"}>
      <Card flush>
        <List>
          {lessons.map(({ id, title, kind, minutes }) => (
            <ListItem
              key={id}
              title={title}
              detail={dots(LESSON_KIND[kind], minutes ? minutesText(minutes) : null)}
              start={<IconTile icon={BookOpen} />}
              href={lessonPath(courseId, id)}
            />
          ))}
        </List>
      </Card>
    </Section>
  );
}

/** Lo que contestó, hasta donde lo permite quien armó el examen. De entrada, solo lo que falló. */
export function Answers({ result: { questions, passed }, mine }: { result: ExamResult; mine: boolean }) {
  const [show, setShow] = useState<"wrong" | "all">("wrong");
  if (!questions || questions.length === 0) {
    return null;
  }
  const title = mine ? "Tus respuestas" : "Sus respuestas";
  const numbered = questions.map((question, index) => ({ question, number: index + 1 }));
  const wrong = numbered.filter(({ question }) => !question.correct);
  const shown = show === "all" ? numbered : wrong;
  if (shown.length === 0) {
    return (
      <Section title={title} lead={`${mine ? "Contestaste" : "Contestó"} todo bien.`}>
        <Row>
          <Button onClick={() => setShow("all")}>{mine ? "Ver mis respuestas" : "Ver sus respuestas"}</Button>
        </Row>
      </Section>
    );
  }
  // Mientras lo pueda volver a presentar, la respuesta correcta no se enseña.
  const hidden = mine && !passed && wrong.some(({ question }) => !question.expected);
  return (
    <Section title={title} lead={hidden ? "Lo correcto está en las clases." : null}>
      <Stack gap={3}>
        {wrong.length > 0 && wrong.length < questions.length ? (
          <Segments
            label="Qué respuestas ver"
            items={[
              { key: "wrong", label: `${mine ? "Fallaste" : "Falló"} ${wrong.length}` },
              { key: "all", label: `Todas, ${questions.length}` }
            ]}
            value={show}
            onChange={setShow}
          />
        ) : null}
        <Card flush className={styles.answers ?? ""}>
          {shown.map(({ question, number }) => (
            <QuestionResult key={question.id} number={number} question={question} mine={mine} />
          ))}
        </Card>
      </Stack>
    </Section>
  );
}
