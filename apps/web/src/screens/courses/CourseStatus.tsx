"use client";

/** En qué va el curso, si ya se guardó, qué le falta y el paso que sigue. Siempre a la vista: al lado en la computadora, abajo en el teléfono. */
import { useEffect, useState } from "react";
import { ArchiveRestore, BookPlus, CloudUpload, Send, type LucideIcon } from "lucide-react";
import type { CourseEditor } from "@/lib/contract";
import { plural } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Button, Card, CoursePill, Row, SaveState, Soft, Stack } from "@/ui";
import { CourseChecklist, pendingIn, type Spot } from "./CourseChecklist";
import type { CourseActions } from "./course-actions";
import type { CourseEditing } from "./course-editing";
import { pendingText } from "./course-words";
import styles from "./course-status.module.css";

export type NextStep = { label: string; icon: LucideIcon; run: () => void };

/** El botón que toca según su estado y lo que esta persona puede hacer. Null: nada por ahora. */
export function useNextStep(course: CourseEditor, actions: CourseActions, assign: () => void): NextStep | null {
  const me = useMe();
  const { status, canEdit, canPublish } = course;
  if (status === "PUBLISHED") {
    return can(me, "ASSIGNMENTS_MANAGE") ? { label: "Asignar curso", icon: BookPlus, run: assign } : null;
  }
  if (status === "ARCHIVED") {
    return canEdit ? { label: "Restaurar", icon: ArchiveRestore, run: actions.restore } : null;
  }
  if (canPublish) {
    return { label: "Publicar", icon: CloudUpload, run: actions.publish };
  }
  return canEdit && status === "DRAFT" ? { label: "Mandar a revisión", icon: Send, run: actions.sendToReview } : null;
}

/** Si ya se guardó. Lo que se está mandando y los nombres que esperan su turno también cuentan. */
export function Saved({ editing: { course, saving, names, busy } }: { editing: CourseEditing }) {
  const { problem, flush } = names;
  return course.canEdit ? (
    <SaveState of={problem ? { state: "failed", problem, flush } : busy || names.waiting ? { ...saving, state: "saving" } : saving} />
  ) : null;
}

type Props = { editing: CourseEditing; next: NextStep | null; busy: boolean };

export function CourseSide({ editing, next, busy, onGo }: Props & { onGo: (spot: Spot) => void }) {
  const { course } = editing;
  const { required, advised } = pendingIn(course);
  const open = course.canEdit && course.status !== "ARCHIVED";
  return (
    <Card>
      <Stack gap={4}>
        <Row between gap={2}>
          <CoursePill of={course.status} />
          <Saved editing={editing} />
        </Row>
        {course.status === "PUBLISHED" ? <Soft>{course.people > 0 ? `Lo ${course.people === 1 ? "tiene" : "tienen"} ${plural(course.people, "persona", "personas")}.` : "Todavía no lo tiene nadie."}</Soft> : null}
        {/* Arriba de la lista: con muchos pendientes, abajo se saldría de la pantalla. */}
        {next ? (
          <Button variant="primary" wide icon={next.icon} busy={busy} onClick={next.run}>
            {next.label}
          </Button>
        ) : null}
        <Slow busy={editing.busy} />
        {open && required.length > 0 ? <strong className={styles.title}>{pendingText(required.length)}</strong> : null}
        {open && required.length + advised.length > 0 ? <CourseChecklist course={course} onGo={onGo} /> : null}
      </Stack>
    </Card>
  );
}

export function CourseBar({ editing, next, busy, onPending }: Props & { onPending: () => void }) {
  const { course } = editing;
  const { required, advised } = pendingIn(course);
  // Ya publicado, los consejos no estorban aquí: siguen en la computadora.
  const count = required.length + (course.status === "PUBLISHED" ? 0 : advised.length);
  const open = course.canEdit && course.status !== "ARCHIVED" && count > 0;
  return (
    <div className={styles.bar} role="region" aria-label="En qué va" data-pinned>
      <div className={styles.state}>
        <CoursePill of={course.status} />
        <Saved editing={editing} />
      </div>
      {open ? (
        <Button onClick={onPending}>{required.length > 0 ? `${required.length === 1 ? "Falta" : "Faltan"} ${required.length}` : plural(advised.length, "consejo", "consejos")}</Button>
      ) : null}
      {next ? (
        <Button variant="primary" busy={busy} onClick={next.run}>
          {next.label}
        </Button>
      ) : null}
      <Slow busy={editing.busy} />
    </div>
  );
}

/** Con más de mil personas puede tardar medio minuto: que no parezca que se quedó pasmado. */
function Slow({ busy }: { busy: boolean }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, [busy]);
  return slow ? (
    <p className={styles.slow} role="status">
      Sigue trabajando. Con mucha gente puede tardar medio minuto.
    </p>
  ) : null;
}
