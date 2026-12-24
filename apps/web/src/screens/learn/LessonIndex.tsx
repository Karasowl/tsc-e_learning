"use client";

/** Todas las clases del curso, a un lado de la que se está viendo. Solo donde hay lugar. */
import type { CourseDetail } from "@/lib/contract";
import { minutesText } from "@/lib/format";
import { Link } from "@/lib/router";
import { cx } from "@/ui";
import { lessonPath, lessonSteps, type LessonStep } from "./progress";
import { StepMark } from "./StepMark";
import styles from "./lesson.module.css";

export function LessonIndex({ course, current }: { course: CourseDetail; current: string }) {
  return (
    <nav className={styles.index} aria-label="Clases del curso">
      {lessonSteps(course).map((module) => (
        <div key={module.id}>
          <p>{module.title}</p>
          <ol>
            {module.lessons.map((lesson) => (
              <li key={lesson.id}>
                <Item courseId={course.id} lesson={lesson} current={lesson.id === current} />
              </li>
            ))}
          </ol>
        </div>
      ))}
    </nav>
  );
}

function Item({ courseId, lesson, current }: { courseId: string; lesson: LessonStep; current: boolean }) {
  const inside = (
    <>
      <StepMark state={lesson.state} number={lesson.number} />
      <span className={styles.itemText}>
        <strong>{lesson.title}</strong>
        <small>{lesson.reason ?? (lesson.minutes ? minutesText(lesson.minutes) : null)}</small>
      </span>
    </>
  );
  return lesson.state === "closed" ? (
    <span className={cx(styles.item, styles.off)}>{inside}</span>
  ) : (
    <Link href={lessonPath(courseId, lesson.id)} replace className={styles.item} {...(current ? { "aria-current": "page" as const } : {})}>
      {inside}
    </Link>
  );
}
