"use client";

/** Una clase por dentro. Aquí es donde más tiempo se pasa: se escribe, se guarda solo y se sigue con la que va. */
import { useState } from "react";
import { ArrowLeft, ArrowRight, Eye, PenLine } from "lucide-react";
import type { CourseEditor, LessonEditor as Lesson } from "@/lib/contract";
import { useApi } from "@/lib/data";
import type { Autosave } from "@/lib/form";
import { useParams, useTitle } from "@/lib/router";
import { LessonBody } from "@/parts/lesson";
import { Button, Loaded, Page, PageHeader, SaveState, Segments, Soft, Stack } from "@/ui";
import { ReadOnlyNotice } from "./CourseNotices";
import { coursePath, lessonPath, quizPath } from "./course-words";
import { LessonForm } from "./LessonForm";
import { useLessonEditing } from "./lesson-editing";
import styles from "./lesson-editor.module.css";

export default function LessonEditor() {
  const { id } = useParams<"id">();
  const lesson = useApi<Lesson>(`/admin/lessons/${id}`);
  const course = useApi<CourseEditor>(lesson.data ? `/admin/courses/${lesson.data.courseId}` : null);
  useTitle(lesson.data?.title);
  return (
    <Page width="wide">
      {lesson.data && course.data ? null : <PageHeader title="Clase" back={{ href: "/gestion/cursos", label: "Cursos" }} />}
      <Loaded of={lesson}>
        {(data) => (
          <Loaded of={course}>
            {(own) => {
              const props = { lesson: data, course: own, reload: lesson.reload };
              return own.canEdit ? <Editor {...props} set={lesson.set} /> : <Reading {...props} />;
            }}
          </Loaded>
        )}
      </Loaded>
    </Page>
  );
}

type Props = { lesson: Lesson; course: CourseEditor; reload: () => Promise<unknown> };

const headOf = (lesson: Lesson, course: CourseEditor) => ({
  title: `Clase ${lesson.position} de ${lesson.total}`,
  back: { href: coursePath(course.id), label: course.title },
  lead: course.modules.find((module) => module.id === lesson.moduleId)?.title
});

function Editor({ lesson, course, reload, set }: Props & { set: (lesson: Lesson) => void }) {
  const editing = useLessonEditing(lesson, set, reload);
  const [view, setView] = useState<"write" | "see">("write");
  const { values } = editing.form;
  const empty = course.modules.some(({ lessons }) => lessons.some((item) => item.id === lesson.id && item.empty));
  return (
    <>
      <PageHeader
        {...headOf(lesson, course)}
        actions={
          <Segments
            label="Cómo se ve la clase"
            value={view}
            onChange={setView}
            items={[
              { key: "write", label: "Escribir", icon: PenLine },
              { key: "see", label: "Ver cómo queda", icon: Eye }
            ]}
          />
        }
      />
      <Stack gap={6}>
        {/* Se esconde en vez de quitarse: así no se cancela una subida ni se pierde el "deshacer". */}
        <div hidden={view === "see"}>
          <LessonForm editing={editing} live={course.status === "PUBLISHED"} empty={empty} />
        </div>
        {view === "see" ? <Look lesson={{ ...lesson, title: values.title, body: values.body || null }} reload={reload} /> : null}
        <Bar lesson={lesson} course={course} saving={editing.saving} />
      </Stack>
    </>
  );
}

function Reading({ lesson, course, reload }: Props) {
  return (
    <>
      <PageHeader {...headOf(lesson, course)} />
      <Stack gap={6}>
        <ReadOnlyNotice course={course} />
        <Look lesson={lesson} reload={reload} />
        <Bar lesson={lesson} course={course} />
      </Stack>
    </>
  );
}

/** Así la ve un colaborador. */
const Look = ({ lesson, reload }: Pick<Props, "lesson" | "reload">) => (
  <article className={styles.look}>
    <Stack gap={5}>
      <h2>{lesson.title}</h2>
      <LessonBody lesson={lesson} onExpired={reload} />
    </Stack>
  </article>
);

/** Si ya se guardó, y pasar a otra clase sin regresar al curso. */
function Bar({ lesson: { previousId, nextId }, course, saving }: Pick<Props, "lesson" | "course"> & { saving?: Autosave }) {
  const exam = course.quizzes.find((quiz) => quiz.status !== "ARCHIVED");
  return (
    <div className={styles.bar} role="region" aria-label="Guardado y otras clases" data-pinned>
      <div className={styles.saved}>{saving ? <SaveState of={saving} /> : <Soft>Solo lectura</Soft>}</div>
      {previousId ? (
        <Button icon={ArrowLeft} href={lessonPath(previousId)} replace aria-label="Clase anterior">
          <span className={styles.word}>Anterior</span>
        </Button>
      ) : null}
      {nextId ? (
        <Button iconEnd={ArrowRight} href={lessonPath(nextId)} replace aria-label="Clase siguiente">
          Siguiente
        </Button>
      ) : exam ? (
        <Button iconEnd={ArrowRight} href={quizPath(exam.id)} aria-label="Ir al examen">
          Examen
        </Button>
      ) : null}
    </div>
  );
}
