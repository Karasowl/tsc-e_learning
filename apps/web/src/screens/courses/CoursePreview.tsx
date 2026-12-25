"use client";

/** El curso como lo ve un colaborador. Es la misma pantalla que abre él, no una copia. */
import { Button, CoursePill, Stack } from "@/ui";
import { CourseSheet } from "../learn/Course";
import type { CourseEditing } from "./course-editing";
import { Saved, type NextStep } from "./CourseStatus";
import styles from "./course-tabs.module.css";

export function CoursePreview({ editing, next, busy }: { editing: CourseEditing; next: NextStep | null; busy: boolean }) {
  const { course } = editing;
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
      <div className={styles.preview}>
        <CourseSheet id={course.id} preview />
      </div>
    </Stack>
  );
}
