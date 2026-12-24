"use client";

/**
 * Una clase mientras se escribe. Lo que se teclea manda sobre lo que contesta la API: nada de lo
 * que regrese al guardar vuelve a armar el texto, porque eso brincaba el cursor y perdía letras.
 */
import { useEffect, useRef, useState } from "react";
import { api, ApiProblem } from "@/lib/api";
import type { CourseEditor, LessonEditor as Lesson, LessonInput } from "@/lib/contract";
import { fill, peek, refresh } from "@/lib/data";
import { useAutosave, useForm } from "@/lib/form";
import { plainText, toast } from "@/ui";
import { SLOW } from "./course-editing";

export const MINUTES_MAX = 999;

type Draft = { title: string; body: string; minutes: number | null };
const draftOf = ({ title, body, minutes }: Lesson): Draft => ({ title, body: body ?? "", minutes });
/** Lo que aquí se escribe, como lo tiene la API. */
const writtenIn = ({ title, minutes, body, textMark }: Lesson) => ({ title, minutes, body, textMark });

const images = (html: string | null) => html?.match(/<img/g)?.length ?? 0;
/** El mismo texto, aunque una de las dos copias ya venga acomodada por la API. */
const sameText = (a: string | null, b: string | null) => plainText(a) === plainText(b) && images(a) === images(b);

const isOutdated = (error: unknown) => error instanceof ApiProblem && error.code === "OUTDATED";

export function useLessonEditing(lesson: Lesson, set: (lesson: Lesson) => void, reload: () => Promise<unknown>) {
  const path = `/admin/lessons/${lesson.id}`;
  const form = useForm(draftOf(lesson));
  const { changes, settle, set: write } = form;
  const shown = useRef(lesson);
  shown.current = lesson;
  /** Lo último que la API confirmó. */
  const known = useRef(writtenIn(lesson));
  /** Textos que salieron de aquí sin que se sepa si llegaron. */
  const unsure = useRef<string[]>([]);
  /** Lo que alguien guardó en otra ventana mientras aquí se escribía. */
  const [clash, setClash] = useState<Lesson | null>(null);
  /** Cambia cuando el texto se toma de otro lado: el editor se vuelve a armar con él. */
  const [round, setRound] = useState(0);

  const put = (input: Partial<LessonInput>) => api.put<Lesson>(path, input, SLOW);

  const refreshCourse = () => {
    fill(`/courses/${lesson.courseId}`, undefined);
    refresh("/admin/courses");
  };

  const show = (next: Lesson) => {
    set(next);
    // Que al abrirla como colaborador no salga la de antes.
    fill(`/lessons/${next.id}`, undefined);
  };

  /** Guarda lo escrito. De la respuesta solo toma eso: lo demás pudo cambiar mientras contestaba. */
  const send = async (input: Partial<Draft>) => {
    const { body } = input;
    try {
      const next = await put(body === undefined ? input : { ...input, body: body || null, textMark: known.current.textMark });
      known.current = {
        ...known.current,
        ...("title" in input ? { title: next.title } : {}),
        ...("minutes" in input ? { minutes: next.minutes } : {}),
        ...("body" in input ? { body: next.body, textMark: next.textMark } : {})
      };
    } catch (error) {
      if (body !== undefined && !isOutdated(error)) {
        unsure.current.push(body);
      }
      throw error;
    }
    if (body !== undefined) {
      unsure.current = [];
    }
    const now = { ...shown.current, ...known.current };
    show(now);
    if (changesCourse(now)) {
      refreshCourse();
    }
  };

  const saving = useAutosave(
    form,
    async (input) => {
      try {
        await send(input);
      } catch (error) {
        if (!isOutdated(error)) {
          throw error;
        }
        const now = await api.get<Lesson>(path);
        if (!unsure.current.some((text) => sameText(now.body, text))) {
          setClash(now);
          throw error;
        }
        // Era un guardado de aquí mismo: sí llegó, y se perdió la respuesta.
        known.current = { ...known.current, body: now.body, textMark: now.textMark };
        await send(input);
      }
    },
    { ready: changes.title?.trim() !== "" && (changes.minutes ?? 0) <= MINUTES_MAX && clash === null }
  );

  /** El texto que hay guardado pasa a ser el punto de partida. */
  const startFrom = ({ body, textMark }: Lesson) => {
    known.current = { ...known.current, body, textMark };
    settle({ body: body ?? "" });
    set({ ...shown.current, body, textMark });
  };
  const adopt = (next: Lesson) => {
    startFrom(next);
    write({ body: next.body ?? "" });
    setRound((now) => now + 1);
  };

  // Lo que cambió en otra ventana entra aquí, menos lo que se está escribiendo.
  const busy = saving.state === "saving";
  useEffect(() => {
    if (busy) {
      return;
    }
    const { title, minutes, textMark } = lesson;
    const theirs: Partial<Draft> = {
      ...(title !== known.current.title && !("title" in changes) ? { title } : {}),
      ...(minutes !== known.current.minutes && !("minutes" in changes) ? { minutes } : {})
    };
    known.current = { ...known.current, title, minutes };
    if (Object.keys(theirs).length > 0) {
      settle(theirs);
      write(theirs);
    }
    if (textMark !== known.current.textMark && !("body" in changes)) {
      adopt(lesson);
      toast.info("El texto cambió en otra ventana. Aquí ya sale el nuevo.");
    }
  }, [busy, lesson, changes]);

  return {
    lesson,
    form,
    saving,
    round,
    clash,
    lookAtTheirs: async () => setClash(await api.get<Lesson>(path)),
    keepTheirs: () => {
      if (clash) {
        adopt(clash);
        setClash(null);
      }
    },
    keepMine: () => {
      if (clash) {
        startFrom(clash);
        setClash(null);
      }
    },
    /** Lo que no es escribir, como poner un video: guarda lo pendiente, lo manda y enseña cómo quedó. */
    change: async (input: Partial<LessonInput>) => {
      await saving.flush();
      show({ ...(await put(input)), ...known.current });
      refreshCourse();
    },
    reload: async () => {
      await reload();
      refreshCourse();
    }
  };
}

/** Si el curso, que enseña de cada clase su título, sus minutos y si está vacía, se quedó con lo de antes. */
function changesCourse({ id, courseId, title, minutes, body }: Lesson): boolean {
  const listed = peek<CourseEditor>(`/admin/courses/${courseId}`)
    ?.modules.flatMap(({ lessons }) => lessons)
    .find((item) => item.id === id);
  return !listed || listed.empty || listed.title !== title || listed.minutes !== minutes || (!plainText(body) && images(body) === 0);
}

export type LessonEditing = ReturnType<typeof useLessonEditing>;
