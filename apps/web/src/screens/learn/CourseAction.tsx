"use client";

/** El botón que hace lo que sigue. Si no depende de la persona, no hay botón: el aviso dice qué pasa. */
import { ArrowRight, RotateCcw } from "lucide-react";
import type { CourseDetail } from "@/lib/contract";
import { Button } from "@/ui";
import { asPreview } from "./progress";
import { useRenew } from "./useRenew";
import { GO_TO_PRIOR } from "./words";
import styles from "./course.module.css";

/** `pinned`: pegado abajo, para no tener que buscarlo en el teléfono. */
export function CourseAction({ course, pinned }: { course: CourseDetail; pinned?: boolean }) {
  const { renew, busy } = useRenew();
  const { kind, label, href } = course.next;
  if (kind !== "RENEW" && href === `/cursos/${course.id}`) {
    return null;
  }
  const button =
    kind === "RENEW" ? (
      <Button variant="primary" size="lg" wide icon={RotateCcw} busy={busy} onClick={() => void renew(course)}>
        {label}
      </Button>
    ) : (
      <Button variant="primary" size="lg" wide iconEnd={ArrowRight} href={asPreview(href, course.preview)}>
        {kind === "CLOSED" ? GO_TO_PRIOR : label}
      </Button>
    );
  return pinned ? (
    <div className={styles.bar} data-pinned>
      {button}
    </div>
  ) : (
    button
  );
}
