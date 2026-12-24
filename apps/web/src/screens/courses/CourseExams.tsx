"use client";

/** El examen del curso, con cuántas preguntas trae. Sus preguntas y sus reglas se escriben en su propia pantalla. */
import { ClipboardCheck } from "lucide-react";
import { api } from "@/lib/api";
import type { CourseEditor, QuizEditor } from "@/lib/contract";
import { minutesText, percentText, plural } from "@/lib/format";
import { Callout, Card, CoursePill, IconTile, List, ListItem, Section, Stack } from "@/ui";
import { AddField } from "./AddField";
import { PART } from "./CourseChecklist";
import type { CourseEditing } from "./course-editing";
import { quizPath } from "./course-words";

type Exam = CourseEditor["quizzes"][number];

const detailOf = ({ status, questions, minutes, passingPercent }: Exam) =>
  status === "ARCHIVED"
    ? "Ya no se presenta. Conserva sus resultados."
    : questions === 0
      ? "Todavía no tiene preguntas"
      : [plural(questions, "pregunta", "preguntas"), minutes ? minutesText(minutes) : "sin límite de tiempo", `se aprueba con ${percentText(passingPercent)}`].join(" · ");

export function CourseExams({ editing: { course, path, change, names } }: { editing: CourseEditing }) {
  const { quizzes, canEdit } = course;
  const live = course.status === "PUBLISHED";
  const current = quizzes.filter((quiz) => quiz.status !== "ARCHIVED");
  const add = (title: string) =>
    change(async () => {
      await api.post<QuizEditor>(`${path}/quizzes`, { title });
      return api.get<CourseEditor>(path);
    });
  return (
    <Section
      id={PART.exam}
      title={current.length > 1 ? "Exámenes" : "Examen"}
      lead={current.length === 0 ? "Sin examen, el curso se acredita al terminar las clases." : live ? null : "Se publica junto con el curso."}
    >
      <Stack gap={3}>
        {live && current.some((quiz) => quiz.status === "DRAFT") ? <Callout tone="warn">El examen en borrador no se le pide a nadie hasta que lo publiques.</Callout> : null}
        {quizzes.length > 0 ? (
          <Card flush>
            <List label="Exámenes del curso">
              {quizzes.map((quiz) => (
                <ListItem
                  key={quiz.id}
                  start={<IconTile icon={ClipboardCheck} />}
                  title={quiz.title}
                  detail={detailOf(quiz)}
                  // Con el curso en borrador, decir que el examen está publicado confundiría: salen juntos.
                  status={live || quiz.status === "ARCHIVED" ? <CoursePill of={quiz.status} /> : null}
                  href={quizPath(quiz.id)}
                />
              ))}
            </List>
          </Card>
        ) : null}
        {canEdit ? (
          <AddField
            label="Nombre del examen nuevo"
            short={current.length === 0 ? "Examen nuevo" : "Otro examen"}
            action="Agregar examen"
            line={names.at("examenes")}
            onAdd={add}
          />
        ) : null}
      </Stack>
    </Section>
  );
}
