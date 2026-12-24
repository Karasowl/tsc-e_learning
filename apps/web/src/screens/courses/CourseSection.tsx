"use client";

/** Una sección con sus clases. */
import { ArrowDown, ArrowUp, Copy, CornerDownRight, PenLine, Trash2 } from "lucide-react";
import type { CourseEditor } from "@/lib/contract";
import { minutesText, plural } from "@/lib/format";
import { Link } from "@/lib/router";
import { IconButton, Menu } from "@/ui";
import { LESSON_KIND } from "../learn/words";
import { AddField } from "./AddField";
import { PART } from "./CourseChecklist";
import type { Names } from "./course-names";
import type { Step } from "./course-order";
import { lessonPath, lessonPreviewPath } from "./course-words";
import styles from "./course-structure.module.css";

export type Section = CourseEditor["modules"][number];
export type Lesson = Section["lessons"][number];

/** Lo que se le puede hacer a una sección y a sus clases. */
export type Tools = {
  busy: boolean;
  names: Names;
  addLesson: (section: Section, title: string) => Promise<unknown>;
  renameSection: (section: Section) => void;
  removeSection: (section: Section) => void;
  moveSection: (section: Section, step: Step) => void;
  renameLesson: (lesson: Lesson) => void;
  copyLesson: (lesson: Lesson) => void;
  removeLesson: (lesson: Lesson) => void;
  moveLesson: (lesson: Lesson, step: Step) => void;
  sendLesson: (lesson: Lesson) => void;
};

export function CourseSection({
  course,
  section,
  at,
  count,
  before,
  tools
}: {
  course: CourseEditor;
  section: Section;
  /** Qué lugar ocupa, y de cuántas. */
  at: number;
  count: number;
  /** Cuántas clases hay en las secciones de arriba. */
  before: number;
  /** Null: solo se consulta. */
  tools: Tools | null;
}) {
  const { title, lessons } = section;
  const minutes = lessons.reduce((sum, lesson) => sum + (lesson.minutes ?? 0), 0);
  return (
    <section className={styles.section} aria-label={title}>
      <header className={styles.head}>
        <div>
          <h2>{title}</h2>
          <small>{[lessons.length > 0 ? plural(lessons.length, "clase", "clases") : "Sin clases", minutes > 0 ? minutesText(minutes) : null].filter(Boolean).join(" · ")}</small>
        </div>
        {tools ? (
          <>
            {count > 1 ? <Arrows name={`seccion-${section.id}`} title={title} first={at === 0} last={at === count - 1} onMove={(step) => tools.moveSection(section, step)} /> : null}
            <Menu
              label={`Más acciones de la sección ${title}`}
              items={[
                { label: "Cambiar el nombre", icon: PenLine, onSelect: () => tools.renameSection(section) },
                count > 1 && { label: "Quitar sección", icon: Trash2, danger: true, disabled: tools.busy, onSelect: () => tools.removeSection(section) }
              ]}
            />
          </>
        ) : null}
      </header>
      {lessons.length > 0 ? (
        <ol className={styles.lessons}>
          {lessons.map((lesson, index) => (
            <li key={lesson.id}>
              <Link href={tools ? lessonPath(lesson.id) : lessonPreviewPath(course.id, lesson.id)}>
                <span className={styles.number}>{before + index + 1}</span>
                <span className={styles.text}>
                  <strong>{lesson.title}</strong>
                  <Detail lesson={lesson} live={course.status === "PUBLISHED"} />
                </span>
              </Link>
              {tools ? (
                <>
                  <Arrows
                    name={lesson.id}
                    title={lesson.title}
                    first={at === 0 && index === 0}
                    last={at === count - 1 && index === lessons.length - 1}
                    onMove={(step) => tools.moveLesson(lesson, step)}
                  />
                  <span className={styles.more}>
                    <Menu
                      label={`Más acciones de la clase ${lesson.title}`}
                      items={[
                        { label: "Cambiar el nombre", icon: PenLine, onSelect: () => tools.renameLesson(lesson) },
                        count > 1 && { label: "Pasar a otra sección", icon: CornerDownRight, onSelect: () => tools.sendLesson(lesson) },
                        { label: "Duplicar", icon: Copy, disabled: tools.busy, onSelect: () => tools.copyLesson(lesson) },
                        "line",
                        { label: "Quitar clase", icon: Trash2, danger: true, disabled: tools.busy, onSelect: () => tools.removeLesson(lesson) }
                      ]}
                    />
                  </span>
                </>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {tools ? (
        <AddField
          id={at === 0 ? PART.lessons : undefined}
          label="Nombre de la clase nueva"
          short="Clase nueva"
          action={`Agregar clase a ${title}`}
          line={tools.names.at(section.id)}
          onAdd={(name) => tools.addLesson(section, name)}
        />
      ) : null}
    </section>
  );
}

function Detail({ lesson, live }: { lesson: Lesson; live: boolean }) {
  if (lesson.empty) {
    return <small className={styles.empty}>{live ? "Está vacía y tu gente ya la ve" : "Falta escribirla"}</small>;
  }
  const { kind, minutes, documents } = lesson;
  return (
    <small>
      {[LESSON_KIND[kind], minutes ? minutesText(minutes) : null, kind !== "RESOURCE" && documents > 0 ? plural(documents, "documento", "documentos") : null]
        .filter(Boolean)
        .join(" · ")}
    </small>
  );
}

/** Con `name` el cursor se queda en lo que se está moviendo, aunque cambie de lugar. */
function Arrows({ name, title, first, last, onMove }: { name: string; title: string; first: boolean; last: boolean; onMove: (step: Step) => void }) {
  return (
    <span className={styles.arrows}>
      <IconButton icon={ArrowUp} name={`subir-${name}`} label={`Subir ${title}`} disabled={first} onClick={() => onMove(-1)} />
      <IconButton icon={ArrowDown} name={`bajar-${name}`} label={`Bajar ${title}`} disabled={last} onClick={() => onMove(1)} />
    </span>
  );
}
