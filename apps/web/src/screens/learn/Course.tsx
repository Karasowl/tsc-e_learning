"use client";

/**
 * Un curso por dentro. Contesta una cosa: qué falta para acreditarlo. El botón rojo hace siempre
 * lo que sigue, y qué sigue lo decide la API, igual que en el inicio y en la lista.
 */
import { BadgeCheck, Clock, Eye } from "lucide-react";
import type { CourseDetail, SessionRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateShort, minutesText, numberText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useParams, useTitle } from "@/lib/router";
import { courseDateText, CourseCover, studyStatus } from "@/parts/course";
import { Files } from "@/parts/files";
import { BackLink, Bones, Callout, Card, cx, Facts, Loaded, Page, PersonLine, Pill, RichText, Section, Split, Stack, StepsMeter, TrainingPill } from "@/ui";
import { CourseAction } from "./CourseAction";
import { CourseNotice } from "./CourseNotice";
import { CourseReview } from "./CourseReview";
import { CourseSteps } from "./CourseSteps";
import { isOff, isWithdrawn, useCourse, usePreview } from "./progress";
import { amountText, dots } from "./words";
import styles from "./course.module.css";

export default function Course() {
  return <CourseSheet {...useParams<"id">()} preview={usePreview()} />;
}

export function CourseSheet({ id, preview }: { id: string; preview: boolean }) {
  const course = useCourse(id, { preview });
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

  return wide ? (
    <Split
      sticky
      side={
        <Card flush>
          {course.coverUrl ? <CourseCover of={course} eager /> : null}
          <div className={styles.side}>
            <State course={course} />
            <CourseAction course={course} />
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
      <header className={cx(styles.hero, course.coverUrl && styles.withCover)}>
        {course.coverUrl ? <CourseCover of={course} eager className={styles.cover ?? ""} /> : null}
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
      <CourseAction course={course} pinned />
    </Stack>
  );
}

/** En qué va y cuándo vence. En vista previa no hay avance que enseñar. */
function State({ course }: { course: CourseDetail }) {
  if (course.preview) {
    return null;
  }
  // Si no lo puede tomar, una fecha encima solo preocupa.
  const date = isOff(course) ? null : courseDateText(course);
  const expired = course.status === "EXPIRED";
  return (
    <div className={styles.state}>
      <p>
        {isWithdrawn(course) ? <Pill icon={Clock}>No disponible</Pill> : <TrainingPill of={studyStatus(course)} />}
        {date ? <span className={cx((course.overdue || expired) && styles.late)}>{date}</span> : null}
      </p>
      {expired ? null : (
        <StepsMeter done={course.lessonsDone} total={course.lessonsTotal} tone={course.status === "COMPLETED" ? "ok" : "red"} label="Clases terminadas" />
      )}
      {/* Ya acreditado, la calificación va en el aviso de abajo. */}
      {course.next.kind === "DONE" ? null : <small>{amountText(course)}</small>}
    </div>
  );
}

const About = ({ course }: { course: CourseDetail }) => (
  <Facts
    items={[
      ["Duración", course.minutes ? minutesText(course.minutes) : null],
      ["Vigencia", course.validityMonths ? plural(course.validityMonths, "mes", "meses") : "No caduca"],
      // La versión y las opiniones solo le sirven a quien arma el curso.
      course.preview ? ["Versión", course.version] : null,
      course.approvedAt ? ["Aprobado", dots(course.approvedByName, dateShort(course.approvedAt))] : null,
      course.preview && course.review.average !== null
        ? ["Opiniones", `${numberText(course.review.average)} de 5 (${numberText(course.review.count)})`]
        : null
    ]}
  />
);

/** Lo que ayuda a prepararse, después de lo que hay que hacer. */
function More({ course }: { course: CourseDetail }) {
  const { instructor } = course;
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
      {/* No va en la columna de al lado: esa se queda fija, y una presentación larga saldría cortada. */}
      {instructor ? (
        <Section title="Quién da el curso">
          <Card>
            <div className={styles.instructor}>
              <PersonLine person={instructor} size={48} />
              {instructor.bio ? <p>{instructor.bio}</p> : null}
            </div>
          </Card>
        </Section>
      ) : null}
    </>
  );
}
