"use client";

/** Volver a tomar el curso desde su constancia. Cuándo se puede lo dice el curso, no los días que falten: TSC ajusta con cuánto se avisa. */
import { ArrowRight, RotateCcw } from "lucide-react";
import type { CourseCard } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { Button } from "@/ui";
import { isDone, isOff } from "../learn/progress";
import { useRenew } from "../learn/useRenew";

/** El curso de una constancia propia, si se puede renovar o ya se está renovando. Con null no se pregunta. */
export function useRenewable(courseId: string | null): CourseCard | null {
  const { data: courses } = useApi<CourseCard[]>(courseId ? "/me/courses" : null);
  const course = courses?.find(({ id }) => id === courseId);
  return course && !isOff(course) && (course.next.kind === "RENEW" || !isDone(course)) ? course : null;
}

export function RenewButton({ course, primary }: { course: CourseCard; primary?: boolean }) {
  const { renew, busy } = useRenew();
  const variant = primary ? "primary" : "secondary";
  return course.next.kind === "RENEW" ? (
    <Button variant={variant} icon={RotateCcw} busy={busy} onClick={() => void renew(course)}>
      Renovar
    </Button>
  ) : (
    <Button variant={variant} iconEnd={ArrowRight} href={course.next.href}>
      Seguir renovando
    </Button>
  );
}
