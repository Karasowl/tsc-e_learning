"use client";

/** Volver a tomar un curso que vence o ya venció. Pregunta primero, porque empieza otra vuelta. */
import { api } from "@/lib/api";
import type { CourseDetail } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { dateLong, daysUntil } from "@/lib/format";
import { confirmAction } from "@/ui";

type Renewable = { id: string; title: string; accreditedUntil: string | null };

export function useRenew(onDone: (course: CourseDetail) => void) {
  const send = useAction((id: string) => api.post<CourseDetail>(`/courses/${id}/renew`), {
    onDone: (course) => {
      onDone(course);
      refresh("/me/");
    }
  });
  const renew = async ({ id, title, accreditedUntil: until }: Renewable) => {
    const sure = await confirmAction({
      title: `¿Renovar "${title}"?`,
      body: `Vas a tomar otra vez las clases y el examen. ${
        until && daysUntil(until) >= 0
          ? `Mientras tanto tu acreditación sigue valiendo hasta el ${dateLong(until)}.`
          : "Al terminar vuelves a estar al día."
      }`,
      confirm: "Renovar",
      cancel: "Ahora no"
    });
    if (sure) {
      await send.run(id);
    }
  };
  return { renew, busy: send.busy };
}
