/**
 * Qué le falta a un curso para poder publicarse, y qué le falta a una pregunta para poder
 * contestarse. Lo usan la lista de cursos, el editor, el botón de publicar y el tablero
 * del instructor.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { ChecklistItem } from "../contract.js";
import { hasGuide } from "./course-templates.js";
import { countGaps, type GradingQuestionType } from "./grading.js";
import type { Db } from "./notify.js";
import { isEmptyHtml } from "./rich-text.js";
import { listText, plural } from "./text.js";

type CheckedQuestion = {
  type: GradingQuestionType;
  prompt: string;
  points: Prisma.Decimal | number;
  options: Array<{ label: string; gapMatch: string | null; isCorrect: boolean }>;
};

/** Por qué no se puede contestar bien una pregunta tal como está. Null si está completa. */
export function questionProblem(question: CheckedQuestion): string | null {
  if (isEmptyHtml(question.prompt)) {
    return "Escribe la pregunta.";
  }
  if (Number(question.points) <= 0) {
    return "Vale 0 puntos: ponle al menos 1.";
  }
  const options = question.options.map((option) => ({ ...option, label: option.label.trim() }));
  const filled = options.filter((option) => option.label !== "");
  const correct = filled.filter((option) => option.isCorrect).length;
  const labels = new Set(filled.map((option) => option.label.toLowerCase()));

  switch (question.type) {
    case "SINGLE_CHOICE":
    case "TRUE_FALSE":
    case "MULTIPLE_CHOICE":
      if (filled.length < options.length) {
        return "Hay una opción vacía: escríbela o quítala.";
      }
      if (filled.length < 2) {
        return "Necesita al menos dos opciones.";
      }
      if (labels.size < filled.length) {
        return "Hay dos opciones iguales.";
      }
      if (correct === 0) {
        return "Marca cuál es la respuesta correcta.";
      }
      return question.type !== "MULTIPLE_CHOICE" && correct > 1 ? "Solo una respuesta puede ser la correcta." : null;
    case "SHORT_TEXT":
      return filled.length === 0 ? "Escribe al menos una respuesta que se acepte." : null;
    case "FILL_IN_THE_BLANK": {
      const gaps = countGaps(question.prompt);
      if (gaps >= 2) {
        return filled.length === gaps
          ? null
          : `Tiene ${gaps} espacios y ${plural(filled.length, "respuesta", "respuestas")}: tiene que haber una por espacio.`;
      }
      return filled.length === 0 ? "Escribe al menos una respuesta que se acepte." : null;
    }
    case "MATCHING":
      if (filled.length < 2) {
        return "Necesita al menos dos parejas.";
      }
      return filled.length < options.length || filled.some((option) => !option.gapMatch?.trim())
        ? "Hay una pareja incompleta."
        : null;
    case "ORDERING":
      // Con dos, basta con verlos volteados para saber la respuesta.
      if (filled.length < 3) {
        return "Necesita al menos tres pasos por ordenar.";
      }
      return labels.size < filled.length ? "Hay dos pasos iguales: no se sabría cuál va primero." : null;
    case "OPEN_ENDED":
      return "Este tipo de pregunta no se califica sola. Cámbiala por otra.";
  }
}

const checkSelect = {
  id: true,
  kind: true,
  status: true,
  excerpt: true,
  teacherId: true,
  durationSec: true,
  certificateEnabled: true,
  certificateHours: true,
  thumbnailAssetId: true,
  _count: { select: { serviceCourses: true } },
  lessons: {
    orderBy: { position: "asc" },
    select: {
      id: true,
      title: true,
      body: true,
      videoUrl: true,
      videoEmbed: true,
      videoAssetId: true,
      durationSec: true,
      _count: { select: { assets: true } }
    }
  },
  quizzes: {
    where: { status: { in: ["DRAFT", "PUBLISHED"] } },
    orderBy: [{ position: "asc" }, { title: "asc" }],
    select: {
      id: true,
      title: true,
      status: true,
      questionsPerAttempt: true,
      questions: {
        where: { archivedAt: null },
        orderBy: { position: "asc" },
        select: {
          type: true,
          prompt: true,
          points: true,
          topic: true,
          options: { select: { label: true, gapMatch: true, isCorrect: true } }
        }
      }
    }
  }
} satisfies Prisma.CourseSelect;

type LessonContent = {
  body: string | null;
  videoUrl: string | null;
  videoEmbed: string | null;
  videoAssetId: string | null;
  _count: { assets: number };
};

/** Una clase sin texto, video ni documentos, o que todavía trae la guía de qué escribir. */
export function isEmptyLesson(lesson: LessonContent): boolean {
  return (
    hasGuide(lesson.body) ||
    (!lesson.videoUrl && !lesson.videoEmbed && !lesson.videoAssetId && lesson._count.assets === 0 && isEmptyHtml(lesson.body))
  );
}

/** Lista de pendientes de cada curso. Lo que falta va primero y lo obligatorio antes que lo recomendado. */
export async function courseChecklists(courseIds: string[], client: Db = getPrisma()): Promise<Map<string, ChecklistItem[]>> {
  const courses = await client.course.findMany({ where: { id: { in: courseIds } }, select: checkSelect });
  return new Map(
    courses.map((course) => {
      const items: ChecklistItem[] = [];
      const add = (key: string, done: boolean, required: boolean, target: string, label: string) =>
        items.push({ key, label, done, required, target });

      add(
        "content",
        course.lessons.length > 0,
        true,
        "structure",
        course.lessons.length > 0 ? `Tiene ${plural(course.lessons.length, "clase", "clases")}` : "Agrega al menos una clase"
      );
      const empty = course.lessons.filter(isEmptyLesson);
      for (const lesson of empty) {
        const target = `lesson:${lesson.id}`;
        const label = hasGuide(lesson.body)
          ? `Escribe la clase "${lesson.title}": todavía trae texto de la guía`
          : `La clase "${lesson.title}" está vacía`;
        add(target, false, true, target, label);
      }
      if (course.lessons.length > 0 && empty.length === 0) {
        add("lessons", true, true, "structure", "Todas las clases tienen contenido");
      }

      for (const quiz of course.quizzes) {
        const target = `quiz:${quiz.id}`;
        const broken = quiz.questions.flatMap((question, index) => (questionProblem(question) ? [index + 1] : []));
        // Al publicar el curso se publican sus exámenes: uno a medias se completa o se quita antes.
        // Con el curso ya publicado, uno en borrador no lo ve nadie y puede esperar.
        const waiting = quiz.status === "DRAFT" && course.status === "PUBLISHED";
        const required = !waiting;
        if (quiz.questions.length === 0) {
          add(target, false, required, target, `El examen "${quiz.title}" no tiene preguntas`);
        } else if (broken.length > 0) {
          add(
            target,
            false,
            required,
            target,
            `En el examen "${quiz.title}" ${broken.length === 1 ? "falta completar la pregunta" : "falta completar las preguntas"} ${listText(broken.map(String), 5)}`
          );
        } else if (waiting) {
          add(target, false, false, target, `El examen "${quiz.title}" sigue en borrador: nadie lo va a ver`);
        } else {
          add(target, true, true, target, `El examen "${quiz.title}" está listo`);
        }
        if (quiz.questions.length > 0 && quiz.questions.some((question) => !question.topic?.trim())) {
          add(
            `topics:${quiz.id}`,
            false,
            false,
            target,
            `Ponle tema a las preguntas de "${quiz.title}" para saber qué reforzar cuando alguien repruebe`
          );
        }
      }
      if (course.quizzes.length === 0) {
        add("exam", false, false, "structure", "Agrega un examen para acreditar con calificación");
      }

      add("teacher", course.teacherId !== null, false, "settings", course.teacherId ? "Tiene instructor" : "Elige quién lo imparte: firma la constancia");
      add("excerpt", Boolean(course.excerpt?.trim()), false, "settings", course.excerpt?.trim() ? "Tiene descripción corta" : "Escribe en una frase de qué trata");
      add("cover", course.thumbnailAssetId !== null, false, "cover", course.thumbnailAssetId ? "Tiene portada" : "Ponle una portada");
      if (course.kind === "SITE_ORDERS") {
        const linked = course._count.serviceCourses > 0;
        add("service", linked, false, "settings", linked ? "Está ligado a su servicio" : "Lígalo al servicio al que pertenece");
      }
      if (course.certificateEnabled) {
        const hours =
          course.certificateHours !== null || Boolean(course.durationSec) || course.lessons.some((lesson) => Boolean(lesson.durationSec));
        add("hours", hours, false, "settings", hours ? "Tiene horas para la constancia" : "Anota cuántas horas acredita: salen en la constancia");
      }

      const weight = (item: ChecklistItem) => (item.done ? 2 : 0) + (item.required ? 0 : 1);
      return [course.id, items.sort((a, b) => weight(a) - weight(b))] as const;
    })
  );
}

/** Cuántas cosas obligatorias faltan. */
export const pendingCount = (items: ChecklistItem[] | undefined): number =>
  (items ?? []).filter((item) => item.required && !item.done).length;
