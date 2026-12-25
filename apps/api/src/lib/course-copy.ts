/**
 * Duplicar un curso o una clase. La copia no trae gente, resultados ni el visto bueno del
 * cliente, y lo que se le haga después no toca a la original.
 *
 * Portadas, videos e imágenes se comparten: un archivo no se borra mientras alguien lo use.
 * Un documento es de una sola clase, así que ese sí se copia en el disco.
 */
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { AuthContext } from "./auth.js";
import { editCourse, openCourse } from "./course-editor.js";
import { LESSON_ORDER } from "./course-lessons.js";
import { firstTeacher, justCreated, logCourse } from "./course-life.js";
import { TITLE_MAX, newSlug } from "./course-structure.js";
import { notFound } from "./http.js";
import { transaction, type Db } from "./notify.js";
import { numberLessons } from "./positions.js";
import { optionContent, questionContent } from "./quiz-questions.js";
import { openFile, removeFromStorage, storedSize, writeFromStream } from "./storage.js";
import { cutText } from "./text.js";

const COPY = " (copia)";
const copyTitle = (title: string): string => `${cutText(title, TITLE_MAX - COPY.length).trimEnd()}${COPY}`;

// ---------------------------------------------------------------------------
// Qué se copia
// ---------------------------------------------------------------------------

const lessonContent = {
  title: true,
  kind: true,
  body: true,
  videoProvider: true,
  videoUrl: true,
  videoEmbed: true,
  videoAssetId: true,
  durationSec: true
} satisfies Prisma.LessonSelect;

const courseContent = {
  title: true,
  kind: true,
  description: true,
  excerpt: true,
  serviceLine: true,
  level: true,
  durationSec: true,
  objectives: true,
  defaultDueDays: true,
  certificateEnabled: true,
  certificateValidityMonths: true,
  certificateHours: true,
  requiresSession: true,
  surveyMode: true,
  thumbnailAssetId: true
} satisfies Prisma.CourseSelect;

const quizContent = {
  title: true,
  // Se queda como estaba. Si el publicado pasara a borrador, sería fácil publicar la copia
  // sin su examen, y la gente quedaría acreditada sin presentarlo.
  status: true,
  position: true,
  timeLimitSec: true,
  passingScorePercent: true,
  maxAttempts: true,
  feedbackMode: true,
  questionsOrder: true,
  autoStart: true,
  hideTimeDisplay: true,
  instructions: true,
  questionsPerAttempt: true,
  lockOnFail: true
} satisfies Prisma.QuizSelect;

/**
 * Los documentos de sus clases y los que son del curso completo. De esos se queda fuera el
 * video que se cambió por otro y la evidencia de una capacitación, donde salen personas.
 */
const documentsOf = (courseId: string): Prisma.AssetWhereInput => ({
  videoForLessons: { none: {} },
  OR: [
    { lesson: { courseId } },
    {
      courseId,
      lessonId: null,
      private: true,
      sessionEvidence: { none: {} },
      OR: [{ mimeType: null }, { mimeType: { not: { startsWith: "video/" } } }]
    }
  ]
});

// ---------------------------------------------------------------------------
// Archivos
// ---------------------------------------------------------------------------

type CopyDocuments = (
  tx: Db,
  documents: Prisma.AssetWhereInput,
  owner: (lessonId: string | null) => { courseId: string; lessonId: string | null }
) => Promise<void>;

/** Presta con qué copiar documentos. Al final no queda en el disco ninguno que nadie use. */
async function copyingDocuments<T>(auth: AuthContext, work: (copy: CopyDocuments) => Promise<T>): Promise<T> {
  const keys: string[] = [];
  try {
    return await work(async (tx, where, owner) => {
      const documents = await tx.asset.findMany({
        where,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { title: true, mimeType: true, storageKey: true, sizeBytes: true, checksum: true, private: true, createdAt: true, lessonId: true }
      });
      const copies: Prisma.AssetCreateManyInput[] = [];
      for (const { lessonId, ...document } of documents) {
        // Está anotado, pero el archivo ya no existe: no hay qué copiar.
        if ((await storedSize(document.storageKey)) === null) {
          continue;
        }
        const id = randomUUID();
        const storageKey = `archivos/${id.slice(0, 2)}/${id}${path.extname(document.storageKey)}`;
        keys.push(storageKey);
        await writeFromStream(storageKey, openFile(document.storageKey));
        copies.push({ ...document, ...owner(lessonId), storageKey, uploadedById: auth.userId });
      }
      await tx.asset.createMany({ data: copies });
    });
  } finally {
    await removeLoose(keys);
  }
}

/**
 * Sobran si la copia falló, o si chocó con otra operación y se hizo desde el principio. Se le
 * pregunta a la base cuáles usa: una falla ya que se guardó no debe dejar una clase sin su archivo.
 */
async function removeLoose(keys: string[]): Promise<void> {
  const used = await getPrisma().asset.findMany({ where: { storageKey: { in: keys } }, select: { storageKey: true } });
  const inUse = new Set(used.map((asset) => asset.storageKey));
  await Promise.all(keys.filter((key) => !inUse.has(key)).map(removeFromStorage));
}

// ---------------------------------------------------------------------------
// Curso
// ---------------------------------------------------------------------------

/** Cada cosa copiada estrena identificador, siempre el mismo para la misma original. */
function newIds() {
  const ids = new Map<string, string>();
  return (id: string): string => {
    const known = ids.get(id) ?? randomUUID();
    ids.set(id, known);
    return known;
  };
}

/** Regresa el identificador de la copia, que nace en borrador. */
export async function copyCourse(auth: AuthContext, courseId: string, wantedTitle: string | null): Promise<string> {
  const original = await openCourse(auth, courseId);
  const title = wantedTitle ?? copyTitle(original.title);
  const teacherId = firstTeacher(auth) ?? original.teacherId;

  const { id, isNew } = await copyingDocuments(auth, (copyDocuments) =>
    transaction(async (tx) => {
      const twin = await justCreated(tx, { title, kind: original.kind, teacherId, serviceId: null }, new Date());
      if (twin) {
        return { id: twin, isNew: false };
      }
      // Que nadie lo cambie a la mitad de la copia.
      await tx.$executeRaw`SELECT id FROM "Course" WHERE id = ${courseId} FOR SHARE`;
      const source = await tx.course.findUniqueOrThrow({
        where: { id: courseId },
        select: {
          ...courseContent,
          prerequisites: { select: { requiresId: true } },
          templateLinks: { select: { templateId: true } },
          modules: { orderBy: { position: "asc" }, select: { id: true, title: true } },
          lessons: { orderBy: LESSON_ORDER, select: { ...lessonContent, id: true, moduleId: true } },
          quizzes: {
            where: { status: { not: "ARCHIVED" } },
            select: {
              ...quizContent,
              id: true,
              moduleId: true,
              questions: {
                where: { archivedAt: null },
                orderBy: { position: "asc" },
                select: { ...questionContent, id: true, options: { select: { ...optionContent, position: true } } }
              }
            }
          }
        }
      });
      const { prerequisites, templateLinks, modules, lessons, quizzes, ...content } = source;
      const idOf = newIds();
      const copy = await tx.course.create({
        data: {
          ...content,
          title,
          slug: newSlug(title),
          teacherId,
          audience: source.kind === "SITE_ORDERS" ? "SERVICE" : "SELECTED",
          prerequisites: { create: prerequisites },
          templateLinks: { create: templateLinks }
        },
        select: { id: true }
      });
      const home = (moduleId: string | null) => ({ courseId: copy.id, moduleId: moduleId && idOf(moduleId) });
      await tx.courseModule.createMany({
        data: modules.map((module, index) => ({ ...module, id: idOf(module.id), courseId: copy.id, position: index + 1 }))
      });
      await tx.lesson.createMany({
        data: lessons.map((lesson, index) => ({
          ...lesson,
          ...home(lesson.moduleId),
          id: idOf(lesson.id),
          slug: newSlug(lesson.title),
          position: index + 1
        }))
      });
      await tx.quiz.createMany({
        data: quizzes.map(({ questions, ...quiz }) => ({ ...quiz, ...home(quiz.moduleId), id: idOf(quiz.id), slug: newSlug(quiz.title) }))
      });
      await tx.question.createMany({
        data: quizzes.flatMap((quiz) =>
          quiz.questions.map(({ options, ...question }, index) => ({
            ...question,
            id: idOf(question.id),
            quizId: idOf(quiz.id),
            position: index + 1
          }))
        )
      });
      await tx.questionOption.createMany({
        data: quizzes.flatMap((quiz) =>
          quiz.questions.flatMap((question) => question.options.map((option) => ({ ...option, questionId: idOf(question.id) })))
        )
      });
      await copyDocuments(tx, documentsOf(courseId), (lessonId) => ({ courseId: copy.id, lessonId: lessonId && idOf(lessonId) }));
      return { id: copy.id, isNew: true };
    })
  );

  if (isNew) {
    await logCourse(auth, id, "COURSE_CREATED", `Duplicó "${original.title}" y creó "${title}".`);
  }
  return id;
}

// ---------------------------------------------------------------------------
// Clase
// ---------------------------------------------------------------------------

/** La copia queda justo después de la original, en la misma sección. */
export async function copyLesson(auth: AuthContext, courseId: string, lessonId: string): Promise<void> {
  await copyingDocuments(auth, (copyDocuments) =>
    editCourse(auth, courseId, async (tx) => {
      await numberLessons(tx, courseId);
      const original = await tx.lesson.findUnique({
        where: { id: lessonId },
        select: { ...lessonContent, moduleId: true, position: true }
      });
      if (!original) {
        throw notFound("Esa clase ya no existe.");
      }
      const { position, ...content } = original;
      const copy = { ...content, title: copyTitle(content.title) };
      // Si la que sigue es una copia que nadie ha tocado, es la misma petición otra vez.
      if ((await tx.lesson.count({ where: { ...copy, courseId, position: position + 1 } })) > 0) {
        return;
      }
      await tx.lesson.updateMany({ where: { courseId, position: { gt: position } }, data: { position: { increment: 1 } } });
      const { id } = await tx.lesson.create({
        data: { ...copy, courseId, slug: newSlug(copy.title), position: position + 1 },
        select: { id: true }
      });
      await copyDocuments(tx, { lessonId, videoForLessons: { none: {} } }, () => ({ courseId, lessonId: id }));
    })
  );
}
