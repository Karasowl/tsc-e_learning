"use client";

/** El curso como lo ve un colaborador. Es la misma pantalla que abre él, no una copia. */
import type { CourseDetail } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { Button, Callout, CoursePill, Stack } from "@/ui";
import Course from "../learn/Course";
import type { CourseEditing } from "./course-editing";
import { Saved, type NextStep } from "./CourseStatus";
import styles from "./course-tabs.module.css";

export function CoursePreview({ editing, next, busy }: { editing: CourseEditing; next: NextStep | null; busy: boolean }) {
  const { course } = editing;
  const seen = useApi<CourseDetail>(`/courses/${course.id}`);
  return (
    <Stack gap={4}>
      <div className={styles.top}>
        <CoursePill of={course.status} />
        <Saved editing={editing} />
        {next ? (
          <Button size="sm" icon={next.icon} busy={busy} onClick={next.run}>
            {next.label}
          </Button>
        ) : null}
      </div>
      {seen.data?.preview === false ? (
        <Callout tone="warn" title="Tú también llevas este curso">
          Por eso aquí sale con tu avance, y las clases que termines sí cuentan.
        </Callout>
      ) : null}
      <div className={styles.preview}>
        <Course />
      </div>
    </Stack>
  );
}
