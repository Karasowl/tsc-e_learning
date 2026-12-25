"use client";

/**
 * El curso mientras se arma. Sus datos y el orden de sus clases se guardan solos. Lo demás,
 * como agregar una clase o publicar, va a la API en el momento y regresa el curso completo.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiProblem } from "@/lib/api";
import type { CourseEditor } from "@/lib/contract";
import { fill, refresh, useAction } from "@/lib/data";
import { useAutosave, useForm } from "@/lib/form";
import { listText } from "@/lib/format";
import { toast } from "@/ui";
import { useNames } from "./course-names";
import type { ModuleOrder } from "./course-order";

/** Con mucha gente, un cambio que asigna o acredita puede tardar medio minuto. */
export const SLOW = { timeoutMs: 120_000 };

/** Lo que se guarda solo. Los textos vacíos llegan a la API como que no hay. */
type CourseDraft = {
  title: string;
  excerpt: string;
  description: string;
  objectives: string[];
  serviceLine: string;
  defaultDueDays: number | null;
  certificateEnabled: boolean;
  certificateValidityMonths: number | null;
  certificateHours: number | null;
  certificateTemplateId: string;
  signatoryIds: string[];
  surveyMode: CourseEditor["surveyMode"];
  approvedByName: string;
  approvedAt: string | null;
  order: ModuleOrder[];
};

const draftOf = (course: CourseEditor): CourseDraft => ({
  title: course.title,
  excerpt: course.excerpt ?? "",
  description: course.description ?? "",
  objectives: course.objectives,
  serviceLine: course.serviceLine ?? "",
  defaultDueDays: course.defaultDueDays,
  certificateEnabled: course.certificateEnabled,
  certificateValidityMonths: course.certificateValidityMonths,
  certificateHours: course.certificateHours,
  certificateTemplateId: course.certificateTemplateId ?? "",
  signatoryIds: course.signatories.map(({ id }) => id),
  surveyMode: course.surveyMode,
  approvedByName: course.approvedByName ?? "",
  approvedAt: course.approvedAt,
  order: course.modules.map(({ id, lessons }) => ({ id, lessonIds: lessons.map((lesson) => lesson.id) }))
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const pick = (draft: CourseDraft, keys: string[]) => Object.fromEntries(Object.entries(draft).filter(([key]) => keys.includes(key))) as Partial<CourseDraft>;

/** Lo más y lo menos que se puede poner en cada número. */
export const LIMITS = {
  defaultDueDays: { min: 1, max: 365 },
  certificateValidityMonths: { min: 1, max: 120 },
  certificateHours: { min: 0.5, max: 999 }
} as const;
const NAMES = { title: "el nombre", defaultDueDays: "el plazo", certificateValidityMonths: "la vigencia", certificateHours: "las horas" } as const;

/** Lo que así como está no se puede guardar. */
const wrongIn = (draft: CourseDraft): Array<keyof typeof NAMES> => [
  ...(draft.title.trim() ? [] : ["title" as const]),
  ...(Object.keys(LIMITS) as Array<keyof typeof LIMITS>).filter((key) => {
    const value = draft[key];
    return value !== null && (value < LIMITS[key].min || value > LIMITS[key].max);
  })
];

export function useCourseEditing(course: CourseEditor, set: (course: CourseEditor) => void, reload: () => Promise<unknown>) {
  const path = `/admin/courses/${course.id}`;
  const form = useForm(draftOf(course));
  /** Lo último que llegó de la API y ya se tomó en cuenta aquí. */
  const seen = useRef(draftOf(course));
  /** Cambia cuando la descripción llega distinta de otro lado: su campo se vuelve a armar. */
  const [round, setRound] = useState(0);

  const show = useCallback(
    (next: CourseEditor) => {
      set(next);
      // La vista previa no puede enseñar lo de antes.
      fill(`/courses/${next.id}`, undefined);
      refresh(`/courses/${next.id}`);
    },
    [set]
  );

  const saving = useAutosave(
    form,
    async (changes) => {
      const { order, ...data } = changes;
      const taken = Object.keys(changes);
      let next: CourseEditor | null = null;
      if (order) {
        try {
          next = await api.put<CourseEditor>(`${path}/order`, { modules: order }, SLOW);
        } catch (error) {
          if (!(error instanceof ApiProblem && error.code === "OUTDATED")) {
            throw error;
          }
          // Alguien agregó o quitó una clase: se enseña cómo está ahora y se acomoda sobre eso.
          toast.error(error.message);
          next = await api.get<CourseEditor>(path);
          taken.splice(taken.indexOf("order"), 1);
        }
      }
      if (Object.keys(data).length > 0) {
        next = await api.put<CourseEditor>(path, Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value === "" ? null : value])), SLOW);
      }
      if (next) {
        // Puede volver un poco distinto, sin el espacio que se acaba de teclear. No se le quita a quien escribe.
        seen.current = { ...seen.current, ...pick(draftOf(next), taken) };
        show(next);
      }
    },
    { ready: wrongIn(form.values).length === 0 }
  );

  // Lo que cambió por otro lado entra al formulario, menos lo que aquí se está escribiendo.
  const { changes, settle, set: write } = form;
  useEffect(() => {
    const fresh = draftOf(course);
    const news = pick(
      fresh,
      (Object.keys(fresh) as Array<keyof CourseDraft>).filter((key) => !same(fresh[key], seen.current[key]) && !(key in changes))
    );
    if (Object.keys(news).length > 0) {
      seen.current = { ...seen.current, ...news };
      settle(news);
      write(news);
      if ("description" in news) {
        setRound((now) => now + 1);
      }
    }
  }, [course, changes, settle, write]);

  /** Los cambios van uno detrás de otro, y antes de cada uno se guarda lo escrito. */
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const change = (work: () => Promise<CourseEditor>): Promise<CourseEditor> => {
    const turn = line.current.then(async () => {
      await saving.flush();
      try {
        const next = await work();
        show(next);
        return next;
      } catch (error) {
        if (error instanceof ApiProblem && error.status === 409) {
          void reload();
        }
        throw error;
      }
    });
    line.current = turn.catch(() => {});
    return turn;
  };
  const action = useAction(change);
  const names = useNames(form.dirty);

  return {
    course,
    path,
    form,
    saving,
    names,
    round,
    show,
    /** Un cambio al curso que no espera: lo manda y enseña cómo quedó. Si falla, avisa. Dos toques cuentan como uno. */
    act: action.run,
    /** Igual, para varios seguidos. Si falla, lo dice quien lo llama. */
    change,
    busy: action.busy,
    /** Al cambiar de pestaña, lo que no se puede guardar vuelve a lo último que sí. */
    dropWrong: () => {
      const wrong = wrongIn(form.values);
      if (wrong.length > 0) {
        form.set(pick(seen.current, wrong));
        toast.info(`No se podía guardar así, y volvió a lo de antes: ${listText(wrong.map((key) => NAMES[key]))}.`);
      }
    }
  };
}

export type CourseEditing = ReturnType<typeof useCourseEditing>;
