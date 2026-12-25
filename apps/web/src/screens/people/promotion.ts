"use client";

/** Subir a alguien de puesto, o asignarle lo que le falta para llegar. Desde su expediente o desde la ruta de puestos. */
import { api } from "@/lib/api";
import type { AssignResult, CourseRef, PersonFile, PersonRef } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { listText, plural } from "@/lib/format";
import { refreshAssignments } from "@/parts/assignments";
import { confirmAction } from "@/ui";

type Who = Pick<PersonRef, "id" | "name">;
type Target = { id: string; name: string };

export function usePromotion() {
  const promote = useAction((person: Who, to: Target) => api.put<PersonFile>(`/people/${person.id}`, { name: person.name, jobProfileId: to.id }), {
    ok: ({ person }) => `${person.name} ya es ${person.jobProfile?.name}.`,
    onDone: () => refresh("/people", "/job-profiles", "/assignments")
  });
  const prepare = useAction(
    (people: Who[], courses: CourseRef[]) =>
      api.post<AssignResult>("/assignments", { courseIds: courses.map((course) => course.id), userIds: people.map((person) => person.id) }),
    {
      ok: (result) => result.message,
      onDone: () => {
        refreshAssignments();
        refresh("/job-profiles");
      }
    }
  );
  return {
    busy: promote.busy || prepare.busy,
    promote: async (person: Who, to: Target, { first = false } = {}) => {
      const sure = await confirmAction({
        title: first ? `¿Poner a ${person.name} como ${to.name}?` : `¿Subir a ${person.name} a ${to.name}?`,
        body: "Cambia su puesto en su expediente y le llegan los cursos que pida ese puesto.",
        confirm: first ? `Poner como ${to.name}` : `Subir a ${to.name}`
      });
      if (sure) {
        await promote.run(person, to);
      }
    },
    /** Asigna `courses` a esta gente. A quien ya tiene alguno no se le repite. */
    prepare: async (people: Who[], courses: CourseRef[], to: Target): Promise<boolean> => {
      const titles = listText(courses.map((course) => course.title));
      const [only] = people.length === 1 ? people : [];
      const sure = await confirmAction({
        title: only ? `¿Asignarle ${plural(courses.length, "curso", "cursos")} a ${only.name}?` : `¿Preparar a ${people.length} personas para ${to.name}?`,
        body: only ? `${titles}. Es lo que le falta para ${to.name}.` : `Se les asigna lo que les falta: ${titles}. A quien ya tiene alguno no se le repite.`,
        confirm: only ? "Asignar" : `Asignar a ${people.length} personas`
      });
      return sure && (await prepare.run(people, courses)) !== undefined;
    }
  };
}
