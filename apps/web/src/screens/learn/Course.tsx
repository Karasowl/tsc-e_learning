"use client";

/**
 * Un curso por dentro. Contesta una cosa: qué falta para acreditarlo. El botón rojo hace siempre
 * lo que sigue, y qué sigue lo decide la API, igual que en el inicio y en la lista.
 */
import { BadgeCheck, Eye } from "lucide-react";
import type { CourseDetail, SessionRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateShort, minutesText, numberText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useParams, useTitle } from "@/lib/router";
import { courseDateText, CourseCover, progressText, studyStatus } from "@/parts/course";
import { Files } from "@/parts/files";
import { BackLink, Bones, Callout, Card, cx, Facts, Loaded, Page, RichText, Section, Split, Stack, StepsMeter, TrainingPill } from "@/ui";
import { CourseAction } from "./CourseAction";
import { CourseNotice } from "./CourseNotice";
import { CourseReview } from "./CourseReview";
import { CourseSteps } from "./CourseSteps";
import { useCourse } from "./progress";
import { dots } from "./words";
import styles from "./course.module.css";

export default function Course() {
  const { id } = useParams<"id">();
  const course = useCourse(id);
  useTitle(course.data?.title);
  return (
    <Page>
      <div>
        <BackLink {...(course.data?.preview ? { href: `/gestion/cursos/${id}`, label: "Regresar" } : { href: "/cursos", label: "Mis cursos" })} />
        <Loaded of={course} loading={<Bones rows={3} height={140} />}>
          {(data) => <Sheet course={data} save={course.set} />}
        </Loaded>
      </div>
    </Page>
  );
}

function Sheet({ course, save }: { course: CourseDetail; save: (course: CourseDetail) => void }) {
  const wide = useMedia("(min-width: 1024px)");
  // Solo importa cuándo es si todavía le falta tomarla.
  const sessions = useApi<SessionRow[]>(course.requiresSession && !course.trainedAt && !course.preview ? "/me/sessions" : null);
  const session = sessions.data?.find((item) => item.course?.id === course.id);

  const title = (
    <>
      {course.kind === "SITE_ORDERS" ? <p className={styles.eyebrow}>{dots("Consignas", course.serviceName)}</p> : null}
      <h1>{course.title}</h1>
    </>
  );
  const about = course.excerpt ? <p className={styles.excerpt}>{course.excerpt}</p> : null;
  const main = (
    <>
      {course.preview ? (
        <Callout icon={Eye} title="Vista previa">
          Así lo ve un colaborador. Nada de lo que hagas aquí se guarda.
        </Callout>
      ) : (
        <CourseNotice course={course} session={session} />
      )}
      {course.status === "COMPLETED" ? <CourseReview course={course} save={save} /> : null}
      <CourseSteps course={course} session={session} />
      <More course={course} />
    </>
  );
  const action = <CourseAction course={course} save={save} />;

  return wide ? (
    <Split
      sticky
      side={
        <Card flush>
          <CourseCover of={course} eager />
          <div className={styles.side}>
            <State course={course} />
            {action}
            <About course={course} />
          </div>
        </Card>
      }
    >
      <Stack gap={8}>
        <header className={styles.head}>
          {title}
          {about}
        </header>
        {main}
      </Stack>
    </Split>
  ) : (
    <Stack gap={6}>
      <header className={styles.hero}>
        <CourseCover of={course} eager className={styles.cover ?? ""} />
        <div className={styles.head}>
          {title}
          <State course={course} />
          {about}
        </div>
      </header>
      {main}
      <Section title="Datos del curso">
        <Card>
          <About course={course} />
        </Card>
      </Section>
      <div className={styles.bar}>{action}</div>
    </Stack>
  );
}

/** En qué va y cuándo vence. En vista previa no hay avance que enseñar. */
function State({ course }: { course: CourseDetail }) {
  if (course.preview) {
    return null;
  }
  const date = courseDateText(course);
  return (
    <div className={styles.state}>
      <p>
        <TrainingPill of={studyStatus(course)} />
        {date ? <span className={cx((course.overdue || course.status === "EXPIRED") && styles.late)}>{date}</span> : null}
      </p>
      <StepsMeter done={course.lessonsDone} total={course.lessonsTotal} tone={course.status === "COMPLETED" ? "ok" : "red"} label="Clases terminadas" />
      <small>{progressText(course)}</small>
    </div>
  );
}

const About = ({ course }: { course: CourseDetail }) => (
  <Facts
    items={[
      ["Duración", course.minutes ? minutesText(course.minutes) : null],
      ["Vigencia", course.validityMonths ? plural(course.validityMonths, "mes", "meses") : "No caduca"],
      ["Instructor", course.instructorName],
      ["Versión", course.version],
      course.approvedAt ? ["Aprobado", dots(course.approvedByName, dateShort(course.approvedAt))] : null,
      // Solo le sirve a quien administra el curso.
      course.preview && course.review.average !== null
        ? ["Opiniones", `${numberText(course.review.average)} de 5 (${numberText(course.review.count)})`]
        : null
    ]}
  />
);

/** Lo que ayuda a prepararse, después de lo que hay que hacer. */
function More({ course }: { course: CourseDetail }) {
  return (
    <>
      {course.documents.length > 0 ? (
        <Section title="Documentos" lead="Los puedes abrir cuando los necesites.">
          <Files files={course.documents} tone="red" />
        </Section>
      ) : null}
      {course.objectives.length > 0 ? (
        <Section title="Lo que vas a aprender">
          <ul className={styles.goals}>
            {course.objectives.map((goal) => (
              <li key={goal}>
                <BadgeCheck aria-hidden />
                {goal}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {course.description ? (
        <Section title="De qué trata">
          <RichText html={course.description} compact />
        </Section>
      ) : null}
    </>
  );
}
