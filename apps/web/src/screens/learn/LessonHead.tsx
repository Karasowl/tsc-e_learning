"use client";

/** Lo de arriba de una clase: regresar, de qué curso es, cuál va y cuánto lleva. */
import { ArrowLeft, CloudOff, Eye } from "lucide-react";
import { useOnline } from "@/lib/connection";
import type { CourseDetail, LessonDetail } from "@/lib/contract";
import { goBack, Link } from "@/lib/router";
import { IconButton, StepsMeter } from "@/ui";
import { coursePath, lessonsOf, usePreview } from "./progress";
import styles from "./lesson.module.css";

export function LessonHead({
  courseId,
  course,
  lesson,
  lessonId
}: {
  courseId: string;
  course: CourseDetail | undefined;
  lesson: LessonDetail | undefined;
  lessonId: string;
}) {
  const online = useOnline();
  const sheet = coursePath(courseId, usePreview());
  const lessons = course ? lessonsOf(course) : [];
  const position = lessons.findIndex((item) => item.id === lessonId) + 1 || lesson?.position;
  const total = lessons.length || lesson?.total;
  return (
    <header className={styles.head}>
      <div className={styles.headRow}>
        <IconButton icon={ArrowLeft} label="Regresar" onClick={() => goBack(sheet)} />
        <Link href={sheet} replace className={styles.course}>
          <strong>{course?.title ?? lesson?.course.title ?? "Curso"}</strong>
          {position && total ? (
            <span>
              Clase {position} de {total}
            </span>
          ) : null}
        </Link>
      </div>
      {course && !course.preview && lessons.length > 0 ? (
        <div className={styles.meter}>
          <StepsMeter done={lessons.filter((item) => item.done).length} total={lessons.length} label="Clases terminadas" />
        </div>
      ) : null}
      {(course ?? lesson)?.preview ? (
        <p className={styles.strip}>
          <Eye aria-hidden />
          Vista previa. Nada de lo que hagas se guarda.
        </p>
      ) : null}
      {online ? null : (
        <p className={styles.strip} role="status">
          <CloudOff aria-hidden />
          Sin conexión. Puedes seguir: lo que termines se guarda en este teléfono.
        </p>
      )}
    </header>
  );
}
