/** Lo que hace un guardia cuando abre la app: tomar clases, presentar examen y opinar. */
import type { CourseDetail, ExamAttempt, ExamResult, SurveyForm, SurveyInput } from "../src/contract.js";
import { answer, sourceOf } from "./answers.js";
import type { Guard } from "./cast.js";
import { need, type World } from "./world.js";

const COMMENTS = [
  "Todo claro, explica con ejemplos de la caseta.",
  "Me gustaría que las prácticas fueran más seguido.",
  "Que nos avisen con más tiempo de la capacitación.",
  "Muy bien, resolvió todas las dudas del grupo.",
  "Faltó ver qué hacer en el turno de noche.",
  "Ninguna, así está bien.",
  "Podría hablar un poco más despacio."
];
const REVIEWS = [
  "Corto y al punto. Lo hice en dos descansos.",
  "Me sirvió para saber qué anotar en la bitácora.",
  "Las imágenes ayudan mucho.",
  null,
  null,
  null
];

/** Temas que a casi todos se les dificultan, para que los reportes tengan algo que contar. */
const isHardTopic = (topic: string) => [...topic].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 4 === 0;

export type Visit = {
  courseKey: string;
  /** Cuántas clases toma. Sin decir, las que alcance. */
  lessons?: number;
  exam?: "yes" | "no" | "fail" | "abandon";
};

export async function study(world: World, guard: Guard, visit: Visit): Promise<void> {
  const { api, clock, random, prisma } = world;
  const who = need(world.people, guard.key);
  const me = api.as(who);
  const courseId = need(world.courses, visit.courseKey);
  await prisma.user.update({ where: { id: who.id }, data: { lastLoginAt: clock.now() } });

  let course = await me.get<CourseDetail>(`/courses/${courseId}`);
  if (course.locked) {
    return;
  }
  const stop = guard.stops?.[visit.courseKey];
  const limit = Math.min(visit.lessons ?? random.whole(1, 4), typeof stop === "number" ? stop - course.lessonsDone : Infinity);
  const pending = course.modules.flatMap((module) => module.lessons).filter((lesson) => !lesson.done);
  for (const lesson of pending.slice(0, Math.max(0, limit))) {
    await me.get(`/lessons/${lesson.id}`);
    await clock.forward((lesson.minutes ?? 5) * random.between(0.7, 1.4));
    await me.post(`/lessons/${lesson.id}/complete`);
  }
  if (random.chance(0.6)) {
    await me.post("/me/notices/read");
  }

  // Quien acaba de ver las clases a veces deja el examen para otro día.
  const later = visit.exam === undefined && pending.length > 0 && random.chance(0.4);
  if (visit.exam === "no" || stop === "exam" || typeof stop === "number" || later) {
    return;
  }
  course = await me.get<CourseDetail>(`/courses/${courseId}`);
  const exam = course.examList.find((item) => item.state === "READY");
  if (exam) {
    await clock.forward(random.between(1, 4));
    await takeExam(world, guard, { quizId: exam.id, courseId, courseKey: visit.courseKey, how: visit.exam ?? "yes" });
  }
}

async function takeExam(
  world: World,
  guard: Guard,
  exam: { quizId: string; courseId: string; courseKey: string; how: "yes" | "fail" | "abandon" }
): Promise<void> {
  const { api, clock, random, prisma } = world;
  const who = need(world.people, guard.key);
  const me = api.as(who);
  const attempt = await me.post<ExamAttempt>("/quizzes/attempts", { quizId: exam.quizId });
  // Lo que se reforzó se queda: la segunda vez le va mejor.
  const tries = await prisma.quizAttempt.count({ where: { userId: who.id, quizId: exam.quizId, status: { in: ["PASSED", "FAILED"] } } });
  const mustFail = exam.how === "fail" || guard.stops?.[exam.courseKey] === "failed";
  const answers = attempt.questions.map((question, index) => {
    const topic = sourceOf(question).topic ?? "";
    const skill = Math.min(0.99, guard.skill + tries * 0.06 - (isHardTopic(topic) ? 0.12 : 0));
    return answer(question, mustFail ? index % 5 > 1 : random.chance(skill));
  });

  const minutes = Math.max(3, attempt.questions.length * random.between(0.45, 0.95));
  await clock.forward(minutes / 2);
  await me.put(`/quizzes/attempts/${attempt.id}/answers`, { answers: answers.slice(0, Math.ceil(answers.length / 2)) });
  if (exam.how === "abandon") {
    return;
  }
  await clock.forward(minutes / 2);
  const result = await me.post<ExamResult>(`/quizzes/attempts/${attempt.id}/submit`, {
    answers,
    leftCount: random.chance(0.12) ? random.whole(1, 3) : 0
  });
  if (result.survey) {
    await clock.forward(1);
    await answerSurvey(world, guard, result.survey);
  }
  if (result.courseCompleted && random.chance(0.4)) {
    await clock.forward(1);
    const body = random.pick(REVIEWS);
    await me.post(`/courses/${exam.courseId}/review`, { rating: random.pick([5, 5, 5, 4, 4, 3]), ...(body ? { body } : {}) });
  }
}

async function answerSurvey({ api, people, random }: World, guard: Guard, survey: SurveyForm): Promise<void> {
  const skips = random.chance(0.15);
  const answers: SurveyInput["answers"] = [];
  for (const { id, kind } of survey.questions) {
    if (kind !== "TEXT") {
      answers.push({ questionId: id, value: kind === "RATING" ? random.pick([5, 5, 5, 4, 4, 4, 3, 2]) : random.chance(0.92) ? 1 : 0 });
    } else if (random.chance(0.5)) {
      answers.push({ questionId: id, text: random.pick(COMMENTS) });
    }
  }
  await api.as(need(people, guard.key)).post("/surveys/responses", { attemptId: survey.attemptId, answers: skips ? [] : answers });
}
