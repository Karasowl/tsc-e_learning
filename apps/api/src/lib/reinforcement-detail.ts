/** Un refuerzo por dentro: qué falló, qué repasar, quién lo puede atender y cómo escribirle. */
import { getPrisma } from "@tsc-capacita/db";
import type { PersonRef, ReinforcementDetail, ReinforcementRow } from "../contract.js";
import { reviewAttempt } from "./attempt-review.js";
import type { AuthContext } from "./auth.js";
import { LESSON_ORDER } from "./course-lessons.js";
import { webUrl } from "./email.js";
import { staffToNotify, type Db } from "./notify.js";
import type { ReinforcementMethod } from "./reinforcement.js";
import { canSeeCourseResults } from "./scope.js";
import { matchesSearch } from "./search.js";
import { listText, sentence, whatsappUrl } from "./text.js";
import { formatDateTime } from "./time.js";
import { attemptRow, attemptSelect, courseSelect, iso, personRef, personSelect, reinforcementRows, reinforcementSelect } from "./views.js";

/** Quien llama ya comprobó que le toca verlo. */
export async function reinforcementDetail(auth: AuthContext, id: string, now: Date): Promise<ReinforcementDetail> {
  const prisma = getPrisma();
  const item = await prisma.reinforcement.findUniqueOrThrow({
    where: { id },
    select: { ...reinforcementSelect, course: { select: { ...courseSelect, teacherId: true } } }
  });
  const { userId, quizId, attemptId } = item;
  const courseId = item.course.id;
  // Aquí salen las respuestas correctas, y quien reprobó va a presentar ese mismo examen.
  const hideAnswers = userId === auth.userId && !canSeeCourseResults(auth, item.course);
  const [rows, history, previous, review, lessons, assignees] = await Promise.all([
    reinforcementRows([item], now),
    prisma.quizAttempt.findMany({
      where: { userId, quizId, preview: false, status: { not: "VOIDED" } },
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      take: 50,
      select: attemptSelect
    }),
    prisma.reinforcement.findMany({
      where: { userId, quizId, status: "RELEASED", createdAt: { lt: item.createdAt } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      select: { id: true, createdAt: true, resolvedAt: true, method: true, notes: true, resolvedBy: { select: { displayName: true } } }
    }),
    attemptId && !hideAnswers ? reviewAttempt(attemptId) : [],
    prisma.lesson.findMany({
      where: { courseId },
      orderBy: LESSON_ORDER,
      select: { id: true, title: true, module: { select: { title: true } } }
    }),
    reinforcementStaff(prisma, { courseId, personId: userId })
  ]);
  const row = rows[0]!;
  const topics = row.topics.map((topic) => topic.topic);
  const attempts = history.map(attemptRow);
  // Cancelado, o ya usó el intento que se le abrió: de este examen ya no hay nada que decirle.
  const settled = row.resolvedAt !== null && (row.status === "CANCELLED" || (attempts[0]?.startedAt ?? "") > row.resolvedAt);
  return {
    ...row,
    history: attempts,
    previous: previous.map(({ id: caseId, createdAt, resolvedAt, method, notes, resolvedBy }) => ({
      id: caseId,
      resolvedAt: iso(resolvedAt ?? createdAt),
      resolvedByName: resolvedBy?.displayName ?? null,
      method: method as ReinforcementMethod | null,
      notes
    })),
    wrongQuestions: review
      .filter((question) => !question.correct)
      .map(({ prompt, topic, given, expected, explanation }) => ({ prompt, topic, given, expected, explanation })),
    lessons: lessonsAbout(topics, lessons).map(({ id: lessonId, title }) => ({ id: lessonId, title })),
    assignees,
    whatsappUrl: whatsappUrl(row.person.phone, `${greeting(row.person.name)}${settled ? "" : ` ${message(row, topics, now)}`}`)
  };
}

/** Quién puede atenderlo: quien imparte el curso, los responsables de su servicio y la administración. */
export async function reinforcementStaff(client: Db, about: { courseId: string; personId: string }): Promise<PersonRef[]> {
  const ids = await staffToNotify(client, { ...about, permission: "TRAINING_RELEASE" });
  const people = await client.user.findMany({
    where: { id: { in: ids, not: about.personId } },
    orderBy: [{ displayName: "asc" }, { id: "asc" }],
    select: personSelect
  });
  return people.map(personRef);
}

type LessonTitle = { id: string; title: string; module: { title: string } | null };

/** Las clases que nombran lo que falló. Si algún tema no aparece en ninguna, van todas: no se sabe en cuál está. */
function lessonsAbout(topics: string[], lessons: LessonTitle[]): LessonTitle[] {
  const about = topics.map((topic) => lessons.filter((lesson) => matchesSearch(topic, lesson.title, lesson.module?.title)));
  return about.length > 0 && about.every((found) => found.length > 0)
    ? lessons.filter((lesson) => about.some((found) => found.includes(lesson)))
    : lessons;
}

const greeting = (name: string) => `Hola, ${name.trim().split(/\s+/)[0]}. Te escribo de TSC.`;

/** Lo que se le escribe a la persona después del saludo, listo para mandarse. */
function message(row: ReinforcementRow, topics: string[], now: Date): string {
  const { title, id } = row.course;
  const what = listText(topics, 4);
  if (row.status === "RELEASED") {
    return `Ya puedes volver a presentar el examen de "${title}". Antes repasa ${what || "tus clases"}: ${webUrl(`/cursos/${id}`)}`;
  }
  const date = row.scheduledFor ? new Date(row.scheduledFor) : null;
  if (date && date > now) {
    const plan = what ? ` Vamos a repasar ${what}.` : "";
    return `${sentence(`Tu refuerzo de "${title}" es el ${formatDateTime(date)}`)}${plan}`;
  }
  return `Quiero ayudarte a repasar${what ? ` ${what}` : ""} para que vuelvas a presentar el examen de "${title}". ¿Cuándo te queda bien?`;
}
