"use client";

/** Lo que pide el curso, paso por paso: sus clases, la capacitación en sitio y el examen al final. */
import { ClipboardCheck, ClipboardList } from "lucide-react";
import type { CourseDetail, ExamCard, SessionRow } from "@/lib/contract";
import { dateLong, listText, minutesText, percentText, plural } from "@/lib/format";
import { placeText } from "@/parts/rows";
import { Card, IconTile, List, ListItem, Section } from "@/ui";
import { lessonPath, lessonSteps, type StepState } from "./progress";
import { StepMark } from "./StepMark";
import { dots, LESSON_KIND, sentence, whenText } from "./words";
import styles from "./steps.module.css";

export function CourseSteps({ course, session }: { course: CourseDetail; session: SessionRow | undefined }) {
  const accredited = course.status === "COMPLETED" || course.status === "EXPIRED";
  const groups = lessonSteps(course);
  const hasEnd = course.requiresSession || course.examList.length > 0;
  if (groups.length === 0 && !hasEnd) {
    return null;
  }
  return (
    <Section title={course.preview ? "Lo que pide" : accredited ? "Lo que tomaste" : "Qué te falta"} lead={course.preview || accredited ? null : whatIsLeft(course)}>
      <Card flush>
        {groups.map(({ id, title, lessons }) => (
          <div key={id} className={styles.group}>
            {groups.length > 1 ? <h3>{title}</h3> : null}
            <List label={title}>
              {lessons.map(({ id: lessonId, title: name, kind, minutes, number, state, reason }) => (
                <ListItem
                  key={lessonId}
                  start={<StepMark state={state} number={number} />}
                  title={name}
                  detail={reason ?? dots(state === "now" && "Es la que sigue", LESSON_KIND[kind], minutes ? minutesText(minutes) : null)}
                  href={state === "closed" ? null : lessonPath(course.id, lessonId)}
                />
              ))}
            </List>
          </div>
        ))}
        {hasEnd ? (
          <div className={styles.group}>
            {groups.length > 1 ? <h3>{course.examList.length > 0 ? "Examen" : "Capacitación en sitio"}</h3> : null}
            <List label="Para acreditarlo">
              {course.requiresSession ? <Session course={course} session={session} /> : null}
              {course.examList.map((exam) => (
                <Exam key={exam.id} exam={exam} preview={course.preview} />
              ))}
            </List>
          </div>
        ) : null}
      </Card>
    </Section>
  );
}

/** "Te faltan 3 clases y el examen." */
function whatIsLeft(course: CourseDetail): string | null {
  const lessons = course.lessonsTotal - course.lessonsDone;
  const exams = course.examList.filter((exam) => exam.state !== "PASSED").length;
  const parts = [
    lessons > 0 ? plural(lessons, "clase", "clases") : null,
    course.requiresSession && !course.trainedAt ? "la capacitación en sitio" : null,
    exams > 0 ? (exams === 1 ? "el examen" : plural(exams, "examen", "exámenes")) : null
  ].filter((part) => part !== null);
  return parts.length > 0 ? `${parts.length === 1 && lessons <= 1 && exams <= 1 ? "Te falta" : "Te faltan"} ${listText(parts)}.` : null;
}

function Session({ course: { trainedAt, preview }, session }: { course: CourseDetail; session: SessionRow | undefined }) {
  const when = session ? sentence([whenText(session.startsAt), placeText(session)].filter(Boolean).join(", ")) : null;
  return (
    <ListItem
      start={<StepMark state={trainedAt ? "done" : "wait"} />}
      title="Capacitación en sitio"
      detail={
        trainedAt
          ? `La tomaste el ${dateLong(trainedAt)}`
          : preview
            ? "La registra el instructor o el supervisor"
            : when
              ? `Es ${when}`
              : "Tu supervisor te va a decir cuándo es."
      }
    />
  );
}

function Exam({ exam, preview }: { exam: ExamCard; preview: boolean }) {
  const ready = exam.state === "READY" || exam.state === "IN_PROGRESS";
  const state: StepState = exam.state === "PASSED" ? "done" : !ready ? "closed" : preview ? "open" : "now";
  return (
    <>
      <ListItem
        start={<StepMark state={state} icon={ClipboardCheck} />}
        title={exam.title}
        detail={
          <>
            {dots(plural(exam.questions, "pregunta", "preguntas"), exam.minutes ? minutesText(exam.minutes) : "Sin límite de tiempo", `Mínimo ${percentText(exam.passingPercent)}`)}
            <br />
            {exam.stateText}
          </>
        }
        href={ready ? `/examen/${exam.id}` : null}
      />
      {exam.lastAttemptId ? (
        <ListItem
          start={<IconTile icon={ClipboardList} />}
          title="Ver mi último resultado"
          detail={dots(
            exam.attemptsUsed > 0 && `Lo has presentado ${plural(exam.attemptsUsed, "vez", "veces")}`,
            exam.bestScore === null ? null : `Tu mejor calificación es ${percentText(exam.bestScore)}`
          )}
          href={`/resultado/${exam.lastAttemptId}`}
        />
      ) : null}
    </>
  );
}
