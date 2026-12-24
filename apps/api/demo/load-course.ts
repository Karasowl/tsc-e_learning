/**
 * Captura un curso de ejemplo con las mismas rutas que usa quien arma cursos. `boss` es de la
 * administración, y decide cuándo se evalúa a quien lo imparte.
 */
import type { CourseEditor, FileLink, LessonEditor, QuizEditor } from "../src/contract.js";
import { demoFile, type Client, type Who } from "./client.js";
import type { DemoCourse } from "./types.js";

export async function loadCourse(api: Client, { author, boss }: { author: Who; boss: Who }, demo: DemoCourse, serviceId?: string): Promise<string> {
  const me = api.as(author);
  const { id: courseId, modules: template, quizzes: drafts } = await me.post<CourseEditor>("/admin/courses", {
    title: demo.title,
    kind: demo.kind,
    excerpt: demo.excerpt,
    ...(demo.serviceLine ? { serviceLine: demo.serviceLine } : {}),
    ...(serviceId ? { serviceId } : {})
  });
  const { surveyMode, ...settings } = demo.settings;
  await me.put(`/admin/courses/${courseId}`, settings);
  await api.as(boss).put(`/admin/courses/${courseId}`, { surveyMode });
  await me.upload(`/admin/courses/${courseId}/cover`, await demoFile(demo.cover));

  const files = new Map<string, Promise<FileLink>>();
  const image = (name: string) => {
    if (!files.has(name)) {
      files.set(name, demoFile(name).then((file) => me.upload<FileLink>("/assets", file, { purpose: "inline", courseId })));
    }
    return files.get(name)!;
  };
  /** Cambia src="demo:foto.webp" por la dirección del archivo ya subido. */
  const withImages = async (html: string) => {
    let body = html.trim();
    for (const [whole, name] of html.matchAll(/demo:([\w.-]+)/g)) {
      body = body.replaceAll(whole, (await image(name!)).url);
    }
    return body;
  };

  for (const { title, lessons } of demo.modules) {
    const editor = await me.post<CourseEditor>(`/admin/courses/${courseId}/modules`, { title });
    const moduleId = editor.modules.at(-1)!.id;
    for (const { video, documents = [], body, ...lesson } of lessons) {
      const { id: lessonId } = await me.post<LessonEditor>(`/admin/courses/${courseId}/lessons`, {
        ...lesson,
        moduleId,
        ...(body ? { body: await withImages(body) } : {}),
        ...(video ? { videoAssetId: (await me.uploadLarge(await demoFile(video), courseId)).id } : {})
      });
      for (const { file, title: name } of documents) {
        await me.upload("/assets", { ...(await demoFile(file)), name: `${name}.pdf` }, { purpose: "document", courseId, lessonId });
      }
    }
  }
  // Las consignas nacen con una plantilla. Ya con las clases buenas, esa sobra.
  for (const module of [...template].reverse()) {
    for (const lesson of module.lessons) {
      await me.delete(`/admin/lessons/${lesson.id}`);
    }
    await me.delete(`/admin/modules/${module.id}`);
  }

  for (const [index, { quiz, questions }] of demo.quizzes.entries()) {
    // Si el curso ya nació con su examen vacío, se llena ese.
    const { id: quizId } = drafts[index] ?? (await me.post<QuizEditor>(`/admin/courses/${courseId}/quizzes`, { ...quiz, status: "DRAFT" }));
    for (const { image: name, ...question } of questions) {
      await me.post(`/admin/quizzes/${quizId}/questions`, {
        ...question,
        ...(name ? { imageAssetId: (await image(name)).id } : {})
      });
    }
    await me.put(`/admin/quizzes/${quizId}`, quiz);
  }
  return courseId;
}
