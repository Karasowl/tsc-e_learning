"use client";

/** El botón que hace lo que sigue. Si no depende de la persona, no hay botón: el aviso dice qué pasa. */
import { ArrowRight, RotateCcw } from "lucide-react";
import type { CourseDetail } from "@/lib/contract";
import { Button } from "@/ui";
import { useRenew } from "./useRenew";

export function CourseAction({ course, save }: { course: CourseDetail; save: (course: CourseDetail) => void }) {
  const { renew, busy } = useRenew(save);
  const { kind, label, href } = course.next;
  if (kind === "RENEW") {
    return (
      <Button variant="primary" size="lg" wide icon={RotateCcw} busy={busy} onClick={() => void renew(course)}>
        {label}
      </Button>
    );
  }
  // Cuando lo que sigue es esta misma ficha, no hay a dónde ir.
  return href === `/cursos/${course.id}` ? null : (
    <Button variant="primary" size="lg" wide iconEnd={ArrowRight} href={href}>
      {label}
    </Button>
  );
}
