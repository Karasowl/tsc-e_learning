"use client";

/** Qué pasa con los cursos de alguien al cambiarlo de servicio o de puesto, antes de guardarlo. */
import type { ReactNode } from "react";
import { BookCheck, BookPlus, CirclePause, type LucideIcon } from "lucide-react";
import type { CourseRef, MovePreview } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { plural } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { Bones, Callout, cx, Problem } from "@/ui";
import styles from "./person.module.css";

export function MovePreviewNote({
  personId,
  change,
  disabled
}: {
  personId: string;
  /** serviceId, position o jobProfileId. Vacío quiere decir ninguno. */
  change: Record<string, string>;
  disabled?: boolean;
}) {
  // La dirección se arma aquí porque un valor vacío también dice algo.
  const query = useDebounced(new URLSearchParams(change).toString(), 250);
  const preview = useApi<MovePreview>(disabled ? null : `/people/${personId}/move?${query}`, undefined, { keep: true });
  if (disabled) {
    return <Callout>Su cuenta está suspendida. Sus cursos se ponen al día cuando la reactives.</Callout>;
  }
  if (!preview.data) {
    return preview.problem ? <Problem of={preview.problem} /> : <Bones rows={1} height={88} />;
  }
  const { enter, pause, keep } = preview.data;
  if (enter.length + pause.length === 0) {
    return (
      <Callout tone="ok" icon={BookCheck}>
        {keep.length > 0 ? "Con este cambio sus cursos siguen igual." : "Con este cambio no le llega ningún curso."}
      </Callout>
    );
  }
  return (
    <div className={cx(styles.preview, preview.refreshing && styles.waiting)} role="status">
      {enter.length > 0 ? (
        <Group icon={BookPlus} title={`Le ${enter.length === 1 ? "llega" : "llegan"} ${plural(enter.length, "curso", "cursos")}`} courses={enter} />
      ) : null}
      {pause.length > 0 ? (
        <Group icon={CirclePause} title={`${plural(pause.length, "curso queda", "cursos quedan")} en pausa`} courses={pause}>
          Lo que lleva avanzado se guarda.
        </Group>
      ) : null}
      {keep.length > 0 ? <p>{keep.length === 1 ? "El otro curso sigue igual." : `Los otros ${keep.length} siguen igual.`}</p> : null}
    </div>
  );
}

function Group({ icon: Icon, title, courses, children }: { icon: LucideIcon; title: string; courses: CourseRef[]; children?: ReactNode }) {
  return (
    <div className={styles.previewGroup}>
      <Icon aria-hidden />
      <div>
        <strong>{title}</strong>
        <ul>
          {courses.map((course) => (
            <li key={course.id}>{course.title}</li>
          ))}
        </ul>
        {children ? <small>{children}</small> : null}
      </div>
    </div>
  );
}
