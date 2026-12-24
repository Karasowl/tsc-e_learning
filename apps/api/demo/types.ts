import type { CourseInput, CourseKind, LessonInput, QuestionInput, QuizInput } from "../src/contract.js";

/** Un curso de ejemplo, tal como lo capturaría quien arma cursos. */
export type DemoCourse = {
  key: string;
  title: string;
  kind: CourseKind;
  /** Una frase, menos de 140 caracteres. */
  excerpt: string;
  serviceLine?: string;
  /** Archivo de demo/files/ */
  cover: string;
  settings: CourseInput;
  modules: Array<{ title: string; lessons: DemoLesson[] }>;
  quizzes: Array<{ quiz: QuizInput; questions: DemoQuestion[] }>;
};

/**
 * `video` y `documents` son archivos de demo/files/. En `body`, una imagen se escribe
 * con src="demo:nombre.webp" y quien carga los datos la cambia por la dirección real.
 */
export type DemoLesson = Omit<LessonInput, "moduleId" | "videoAssetId"> & {
  video?: string;
  documents?: Array<{ file: string; title: string }>;
};

/** `image` es un archivo de demo/files/ */
export type DemoQuestion = Omit<QuestionInput, "imageAssetId"> & { image?: string };
