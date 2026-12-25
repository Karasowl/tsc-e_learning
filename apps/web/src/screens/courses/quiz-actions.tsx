"use client";

/** Publicar, regresar a borrador, quitar y probar un examen. Lo que le cambia algo a la gente se advierte antes. */
import { api } from "@/lib/api";
import type { CourseEditor, ExamAttempt, ExamIntro } from "@/lib/contract";
import { fill, useAction } from "@/lib/data";
import { plural } from "@/lib/format";
import { navigate } from "@/lib/router";
import { useMe } from "@/lib/session";
import { confirmAction, Stack, toast } from "@/ui";
import { startSheet } from "../exam/sheet";
import { isReady, type Quiz } from "./quiz-words";

const ONLY = "Es el único examen del curso. Al quitarlo, quien ya vio todas las clases queda acreditado en ese momento.";

/** `fix` lleva a la pregunta que hay que corregir, o a escribir la primera. */
export function useQuizActions(quiz: Quiz, change: (quiz: Quiz) => void, fix: (questionId: string | null) => void) {
  const me = useMe();
  const path = `/admin/quizzes/${quiz.id}`;
  const coursePath = `/admin/courses/${quiz.courseId}`;
  // Cómo está el curso se pregunta en el momento: otra persona pudo quitar el otro examen hace un minuto.
  const course = useAction(() => api.get<CourseEditor>(coursePath));
  const status = useAction((next: "DRAFT" | "PUBLISHED") => api.put<Quiz>(path, { status: next }), { onDone: change });
  const drop = useAction(() => api.delete<CourseEditor>(path));
  const intro = useAction(() => api.get<ExamIntro>(`/quizzes/${quiz.id}/intro`));
  const begin = useAction(() => api.post<ExamAttempt>("/quizzes/attempts", { quizId: quiz.id, preview: true }));

  const readCourse = async () => {
    const now = await course.run();
    if (!now) {
      return null;
    }
    const live = now.status === "PUBLISHED";
    const others = now.quizzes.some((other) => other.id !== quiz.id && other.status === "PUBLISHED");
    return { live, only: live && quiz.status === "PUBLISHED" && !others };
  };

  const publish = async () => {
    const broken = quiz.questions.filter((question) => !isReady(question));
    const [first] = broken;
    if (quiz.questions.length === 0 || first) {
      const number = first ? quiz.questions.indexOf(first) + 1 : 0;
      const go = await confirmAction({
        title: "Todavía no se puede publicar",
        body: !first
          ? "El examen no tiene preguntas. Agrega al menos una."
          : broken.length === 1
            ? `A la pregunta ${number} le falta algo: ${first.problem}`
            : `A ${broken.length} preguntas les falta algo. En la ${number}: ${first.problem}`,
        confirm: first ? `Corregir la ${number}` : "Agregar pregunta",
        cancel: "Ahora no"
      });
      if (go) {
        fix(first?.id ?? null);
      }
      return;
    }
    const now = await readCourse();
    if (!now) {
      return;
    }
    const sure =
      !now.live ||
      (await confirmAction({
        title: `¿Publicar ${quiz.title}?`,
        body: "El curso ya está publicado. Desde este momento se le pide a quienes lo toman y todavía no lo acreditan. A quien ya lo acreditó no se le quita nada.",
        confirm: "Publicar examen"
      }));
    if (sure && (await status.run("PUBLISHED"))) {
      toast.ok(now.live ? "Examen publicado" : "Examen listo. Se va a pedir cuando se publique el curso.");
    }
  };

  const unpublish = async () => {
    const now = await readCourse();
    if (!now) {
      return;
    }
    const sure =
      !now.live ||
      (await confirmAction({
        title: `¿Regresar ${quiz.title} a borrador?`,
        body: now.only ? ONLY : "Deja de pedirse para acreditar el curso hasta que lo publiques otra vez. Los refuerzos pendientes esperan.",
        confirm: "Regresar a borrador",
        danger: true
      }));
    if (sure && (await status.run("DRAFT"))) {
      toast.ok("El examen está en borrador");
    }
  };

  const remove = async () => {
    const now = await readCourse();
    if (!now) {
      return;
    }
    const kept = quiz.attempts > 0;
    const sure = await confirmAction({
      title: `¿${kept ? "Archivar" : "Quitar"} ${quiz.title}?`,
      body: (
        <Stack gap={2}>
          {now.only ? <p>{ONLY}</p> : null}
          <p>
            {kept
              ? `Ya lo presentaron ${plural(quiz.attempts, "vez", "veces")}, así que no se borra: esos resultados se conservan. Deja de pedirse y sus refuerzos pendientes se cancelan.`
              : quiz.questions.length > 0
                ? `Se borra con ${quiz.questions.length === 1 ? "su pregunta" : `sus ${quiz.questions.length} preguntas`}. No se puede recuperar.`
                : "Todavía no tiene preguntas."}
          </p>
        </Stack>
      ),
      confirm: kept ? "Archivar examen" : "Quitar examen",
      danger: true
    });
    const left = sure ? await drop.run() : undefined;
    if (left) {
      fill(coursePath, left);
      toast.ok(kept ? "Examen archivado" : "Examen quitado");
      await navigate(`/gestion/cursos/${quiz.courseId}`, { replace: true });
    }
  };

  const restore = async () => {
    if (await status.run("DRAFT")) {
      toast.ok("El examen está otra vez en borrador");
    }
  };

  const rehearse = async () => {
    const now = await intro.run();
    if (!now) {
      return;
    }
    // Con el curso asignado también lo presenta de verdad, y solo cabe uno a la vez.
    if (now.openAttemptId && !now.preview) {
      const go = await confirmAction({
        title: "Tienes este examen empezado",
        body: "También te toca presentarlo de verdad y ya lo empezaste. Entrégalo primero y después lo pruebas.",
        confirm: "Ir a mi examen",
        cancel: "Ahora no"
      });
      if (go) {
        await navigate(`/examen/${quiz.id}`);
      }
      return;
    }
    const paper = await begin.run();
    if (paper) {
      startSheet(me.id, paper);
      await navigate(`/examen/${quiz.id}/presentar`);
    }
  };

  return {
    busy: [course, status, drop, intro, begin].some((action) => action.busy),
    publish: () => void publish(),
    unpublish: () => void unpublish(),
    remove: () => void remove(),
    restore: () => void restore(),
    rehearse: () => void rehearse()
  };
}
