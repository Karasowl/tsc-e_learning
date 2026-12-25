"use client";

/** Qué sigue para quien presentó: el paso, por qué, y el botón que lo hace. */
import type { CourseDetail, ExamResult, LearnerHome, LessonItem } from "@/lib/contract";
import { useApi, type Loadable } from "@/lib/data";
import { listText, plural } from "@/lib/format";
import { Bones, Button, Card, Section, Stack } from "@/ui";
import { sentence, whenText } from "../learn/words";
import { CLOSED_TITLE, wayOut } from "./ways";

type Props = {
  result: ExamResult;
  course: Loadable<CourseDetail>;
  /** Las clases que tocan lo que falló. */
  review: LessonItem[];
};

export function NextStep({ result, course, review }: Props) {
  if (result.passed && result.courseCompleted) {
    return <NextCourse main={!result.certificate} />;
  }
  if (!course.data && !course.problem) {
    return <Waiting />;
  }
  const [title, text] = result.passed ? stillMissing(course.data) : afterFailing(result, course.data);
  return <Step title={title} text={text} {...wayOut(course.data, result.course.id, result.passed ? null : review[0])} main />;
}

const Waiting = () => (
  <Section title="Lo que sigue">
    <Bones rows={1} height={150} />
  </Section>
);

const Step = ({ title, text, label, href, main }: { title: string; text: string; label: string; href: string; main: boolean }) => (
  <Section title={title}>
    <Card>
      <Stack gap={4}>
        <p>{text}</p>
        <Button variant={main ? "primary" : "secondary"} wide href={href}>
          {label}
        </Button>
      </Stack>
    </Card>
  </Section>
);

/** Acreditó el curso. Lo que sigue es otro, si le falta alguno. */
function NextCourse({ main }: { main: boolean }) {
  const home = useApi<LearnerHome>("/me/home");
  if (!home.data && !home.problem) {
    return <Waiting />;
  }
  const next = home.data?.next;
  const step = next && ["EXAM_OPEN", "EXAM_READY", "LESSON", "RENEW"].includes(next.kind) ? next : null;
  if (step) {
    return <Step title={`Lo que sigue: ${step.title}`} text={step.detail} label={step.label} href={step.href} main={main} />;
  }
  return home.data?.summary.percent === 100 ? (
    <Step title="Ya acreditaste este curso" text="Con este ya tienes al día todo lo que se te asignó." label="Ver mi crecimiento" href="/crecimiento" main={main} />
  ) : (
    <Step title="Ya acreditaste este curso" text="Lo que tengas pendiente está en tu inicio." label="Ir al inicio" href="/inicio" main={main} />
  );
}

/** Aprobó, pero el curso pide algo más que este examen. */
function stillMissing(course: CourseDetail | undefined): [string, string] {
  if (!course) {
    return ["Lo que sigue", "En tu curso ves lo que falta para acreditarlo."];
  }
  const lessons = course.lessonsTotal - course.lessonsDone;
  const exams = course.examList.filter((exam) => exam.state !== "PASSED").length;
  const missing = [
    lessons > 0 ? plural(lessons, "clase", "clases") : "",
    course.requiresSession && !course.trainedAt ? "la capacitación en sitio" : "",
    exams > 0 ? plural(exams, "examen", "exámenes") : ""
  ].filter(Boolean);
  return ["Lo que sigue en este curso", missing.length > 0 ? `Para acreditarlo falta: ${listText(missing)}.` : `${course.next.label}.`];
}

function afterFailing({ state, stateText, attemptsLeft }: ExamResult, course: CourseDetail | undefined): [string, string] {
  switch (state) {
    case "READY":
      return [
        "Lo puedes volver a presentar",
        `Repasa primero lo que fallaste.${attemptsLeft === null ? "" : ` Te ${attemptsLeft === 1 ? "queda" : "quedan"} ${plural(attemptsLeft, "intento", "intentos")}.`}`
      ];
    case "IN_PROGRESS":
      return ["Ya tienes otro intento abierto", stateText];
    case "PASSED":
      return ["Después ya lo aprobaste", stateText];
    case "REINFORCEMENT": {
      const help = course?.reinforcement;
      if (!help) {
        return ["Vas a reforzar lo que faltó", stateText];
      }
      const who = help.assigneeName ?? "Tu supervisor";
      const when = help.scheduledFor ? `${who} lo va a ver contigo ${whenText(help.scheduledFor)}` : `${who} te va a buscar para verlo contigo`;
      return ["Vas a reforzar lo que faltó", `${sentence(when)} Después se abre otro intento de tu examen.`];
    }
    default:
      return [CLOSED_TITLE[state], stateText];
  }
}
