import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExamResult, SurveyForm, SurveyQuestion, SurveySummary } from "../contract.js";
import { getSettings, saveSettings, type OrgSettings } from "../lib/settings.js";
import { surveyFor } from "../lib/survey-form.js";
import { startApp, type TestUser } from "../test/harness.js";

const DAY = 86_400_000;

const app = await startApp();
if (app) {
  const { prisma } = app;
  const boss = await app.user({ name: "Ada Administra", roles: ["ADMIN"] });
  const saveQuestions = async (items: Array<Omit<SurveyQuestion, "id"> & { id?: string }>): Promise<SurveyQuestion[]> => {
    const { status, body } = await app.as(boss).put("/surveys/questions", { items });
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  };

  test("la evaluación sale al entregar, igual al recargar, y se contesta una sola vez", async () => {
    const surveys = async (change: Partial<OrgSettings["surveys"]>) =>
      saveSettings("surveys", { ...(await getSettings()).surveys, ...change }, boss.id);
    const questions = await saveQuestions([
      { prompt: "¿Explica claro?", kind: "RATING", active: true },
      { prompt: "¿Te trató con respeto?", kind: "YES_NO", active: true },
      { prompt: "¿Qué mejorarías?", kind: "TEXT", active: true },
      { prompt: "¿Llegó a tiempo?", kind: "YES_NO", active: false }
    ]);
    const teacher = await app.user({ name: "Inés Prado", roles: ["TEACHER"] });
    const guard = await app.user({ name: "Beto Luna" });
    const course = await app.course({ lessons: 0, teacherId: teacher.id, surveyMode: "ALWAYS" });
    const quiz = await app.quiz(course.id, { questions: 1 });
    await app.enroll(guard.id, course.id);
    await app.enroll(teacher.id, course.id);
    /** Presenta, reprueba y regresa la evaluación que le salió, después de recargar la pantalla. */
    const present = async (person: TestUser, preview = false): Promise<SurveyForm | null> => {
      const api = app.as(person);
      const { body: opened } = await api.post("/quizzes/attempts", { quizId: quiz.id, preview });
      const result: ExamResult = (await api.post(`/quizzes/attempts/${opened.id}/submit`, { answers: [] })).body;
      assert.equal(result.passed, false);
      const again: ExamResult = (await api.get(`/quizzes/attempts/${opened.id}/result`)).body;
      assert.deepEqual(again.survey, result.survey);
      return result.survey;
    };

    const survey = (await present(guard))!;
    assert.equal(survey.instructorName, "Inés Prado");
    const byId = (list: SurveyQuestion[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(byId(survey.questions), byId(questions.filter((question) => question.active)));
    assert.equal((await app.as(teacher).get(`/quizzes/attempts/${survey.attemptId}/result`)).body.survey, null);

    const reply = (value: number) => ({
      attemptId: survey.attemptId,
      answers: survey.questions.map(({ id, kind }) => ({ questionId: id, ...(kind === "TEXT" ? { text: "Más práctica" } : { value }) }))
    });
    assert.equal((await app.as(teacher).post("/surveys/responses", reply(1))).status, 404);
    const wrong = await app.as(guard).post("/surveys/responses", reply(5));
    const yesNo = survey.questions.findIndex((question) => question.kind === "YES_NO");
    assert.deepEqual([wrong.status, Object.keys(wrong.body.fields)], [400, [`answers.${yesNo}.value`]]);
    const taps = await Promise.all([1, 2, 3].map(() => app.as(guard).post("/surveys/responses", reply(1))));
    assert.deepEqual(taps.map((response) => [response.status, response.body]), Array(3).fill([200, { ok: true }]));
    assert.deepEqual([await prisma.surveyResponse.count(), await prisma.surveyAnswer.count()], [1, 3]);
    assert.equal((await app.as(guard).get(`/quizzes/attempts/${survey.attemptId}/result`)).body.survey, null);

    // No se le vuelve a preguntar hasta que pasan los días. No contestar también cuenta.
    assert.equal(await present(guard), null);
    await prisma.surveyResponse.updateMany({ data: { createdAt: new Date(Date.now() - 31 * DAY) } });
    const later = (await present(guard))!;
    assert.equal((await app.as(guard).post("/surveys/responses", { attemptId: later.attemptId, answers: [] })).status, 200);
    assert.deepEqual([await present(guard), await prisma.surveyAnswer.count()], [null, 3]);

    // Con varios exámenes entregados a la vez, solo cuenta una evaluación.
    const hasty = await app.user();
    const waiting = ["uno", "dos", "tres"].map((id) => ({ id, quizId: quiz.id, userId: hasty.id, status: "FAILED" as const, submittedAt: new Date() }));
    await prisma.quizAttempt.createMany({ data: waiting });
    const sent = await Promise.all(waiting.map(({ id }) => app.as(hasty).post("/surveys/responses", { ...reply(1), attemptId: id })));
    assert.ok(sent.every(({ status, body }) => status === 200 || body.code === "SURVEY_CLOSED"));
    assert.equal(await prisma.surveyResponse.count({ where: { userId: hasty.id } }), 1);
    await prisma.surveyResponse.deleteMany({ where: { userId: hasty.id } });

    // Unas veces sí y otras no, y no siempre la misma pregunta. Lo decide cada intento.
    await surveys({ everyDays: 0, questionsPerSurvey: 1 });
    await prisma.course.update({ where: { id: course.id }, data: { surveyMode: "SOMETIMES" } });
    const ids = Array.from({ length: 12 }, (_, index) => `intento-${index}`);
    const finished = { quizId: quiz.id, userId: guard.id, status: "FAILED" as const, submittedAt: new Date() };
    await prisma.quizAttempt.createMany({ data: ids.map((id) => ({ id, ...finished })) });
    const forms = (await Promise.all(ids.map((id) => surveyFor(id, new Date())))).flatMap((item) => item?.form ?? []);
    assert.ok(forms.length > 0 && forms.length < ids.length);
    assert.ok(new Set(forms.map((form) => form.questions[0]!.prompt)).size > 1);

    await prisma.course.update({ where: { id: course.id }, data: { surveyMode: "ALWAYS" } });
    assert.ok(await present(guard));
    assert.deepEqual([await present(teacher), await present(boss, true)], [null, null], "ni a uno mismo ni en vista previa");
    await surveys({ enabled: false });
    assert.equal(await present(guard), null);
    const closed = await app.as(guard).post("/surveys/responses", { attemptId: ids[0], answers: [] });
    assert.deepEqual([closed.status, closed.body.code], [409, "SURVEY_CLOSED"]);
    await surveys({ enabled: true });
    await prisma.course.update({ where: { id: course.id }, data: { surveyMode: "NEVER" } });
    assert.equal(await present(guard), null);
  });

  test("los resultados salen con las respuestas mínimas y nunca dicen quién contestó", async () => {
    const [clear, respect, improve] = (await saveQuestions([
      { prompt: "¿Domina el tema?", kind: "RATING", active: true },
      { prompt: "¿Resolvió tus dudas?", kind: "YES_NO", active: true },
      { prompt: "¿Qué le dirías?", kind: "TEXT", active: true }
    ])) as [SurveyQuestion, SurveyQuestion, SurveyQuestion];
    const ana = await app.user({ name: "Ana Instruye", roles: ["TEACHER"] });
    const leo = await app.user({ name: "Leo Instruye", roles: ["TEACHER"] });
    const course = await app.course({ teacherId: ana.id });
    const other = await app.course({ teacherId: leo.id });
    const guards: TestUser[] = [];
    const answer = async (instructor: TestUser, courseId: string, at: string, given: { rate?: number; yes?: number; text?: string }) => {
      const guard = await app.user({ name: `Testigo ${guards.length}` });
      guards.push(guard);
      await prisma.surveyResponse.create({
        data: {
          userId: guard.id,
          courseId,
          instructorId: instructor.id,
          createdAt: new Date(at),
          answers: {
            create: [
              ...(given.rate === undefined ? [] : [{ questionId: clear.id, value: given.rate }]),
              ...(given.yes === undefined ? [] : [{ questionId: respect.id, value: given.yes }]),
              ...(given.text === undefined ? [] : [{ questionId: improve.id, text: given.text }])
            ]
          }
        }
      });
    };
    const summary = async (who: TestUser, query = ""): Promise<SurveySummary[]> => {
      const { status, body } = await app.as(who).get(`/surveys/summary${query}`);
      assert.equal(status, 200, JSON.stringify(body));
      const text = JSON.stringify(body);
      assert.ok(guards.every((guard) => !text.includes(guard.id) && !text.includes(guard.displayName)));
      return body;
    };

    await answer(ana, course.id, "2026-10-05T16:00:00Z", { rate: 5, text: "Que hable más fuerte" });
    await answer(ana, course.id, "2026-10-20T16:00:00Z", { rate: 4, yes: 1 });
    await answer(ana, course.id, "2026-10-21T16:00:00Z", {});
    const [few] = await summary(ana);
    // Ni cuántas van: con pocas, el conteo dice quién ya contestó.
    assert.deepEqual(few, { instructor: few!.instructor, responses: 0, hidden: true, average: null, questions: [], byMonth: [] });

    // Las 11:30 de la noche del 31 en México ya son noviembre en hora universal.
    await answer(ana, course.id, "2026-11-01T05:30:00Z", { rate: 4, yes: 1 });
    await answer(ana, course.id, "2026-11-10T16:00:00Z", { rate: 1, text: "Buen trato" });
    await answer(leo, other.id, "2026-11-10T16:00:00Z", { rate: 2 });
    const all = (await summary(boss)).filter((item) => [ana.id, leo.id].includes(item.instructor.id));
    assert.deepEqual(all.map((item) => [item.instructor.name, item.responses, item.hidden]), [["Ana Instruye", 4, false], ["Leo Instruye", 1, true]]);
    assert.deepEqual([all[0]!.average, all[0]!.byMonth], [3.5, [{ month: "2026-10", average: 4.3, responses: 3 }]]);
    assert.deepEqual(all[0]!.questions, [
      { id: clear.id, prompt: "¿Domina el tema?", kind: "RATING", average: 3.5, yesPercent: null, comments: [] },
      { id: respect.id, prompt: "¿Resolvió tus dudas?", kind: "YES_NO", average: null, yesPercent: null, comments: [] },
      {
        id: improve.id,
        prompt: "¿Qué le dirías?",
        kind: "TEXT",
        average: null,
        yesPercent: null,
        comments: ["Buen trato", "Que hable más fuerte"]
      }
    ]);

    // Pedir desde el 6 no quita a quien contestó el 5: así no se sabe qué puso.
    const october = await summary(boss, "?from=2026-10-06&to=2026-10-20");
    assert.deepEqual([october[0]!.responses, october[0]!.average], [3, 4.3]);
    // Quien imparte no ve la cuarta hasta que haya otras tres: comparando con lo de ayer sabría qué puso.
    const [own] = await summary(ana);
    assert.deepEqual([own!.responses, own!.average, own!.byMonth], [3, 4.3, []]);
    assert.deepEqual(own!.questions.flatMap((question) => question.comments), ["Que hable más fuerte"]);
    assert.deepEqual([await summary(ana, `?courseId=${course.id}`), await summary(ana, "?from=2026-11-01")], [[own], [own]]);
    assert.deepEqual(await summary(boss, `?courseId=${course.id}&instructorId=${ana.id}`), [all[0]]);
    assert.deepEqual([await summary(ana, `?instructorId=${leo.id}`), await summary(boss, `?courseId=${course.id}&instructorId=${leo.id}`)], [[], []]);
    assert.equal((await app.as(ana).get("/surveys/summary?from=2026-11-02&to=2026-11-01")).status, 400);
    assert.equal((await app.as(guards[0]!).get("/surveys/summary")).status, 403);
  });

  test("las preguntas con respuestas se apagan y no se pierden, y las demás se quitan", async () => {
    const first = await saveQuestions([
      { prompt: "¿Es puntual?", kind: "YES_NO", active: true },
      { prompt: "¿Explica claro?", kind: "RATING", active: true },
      { prompt: "¿Repite lo difícil?", kind: "YES_NO", active: true },
      { prompt: "Sin respuestas", kind: "TEXT", active: true }
    ]);
    const [punctual, clear, repeats, unused] = first as [SurveyQuestion, SurveyQuestion, SurveyQuestion, SurveyQuestion];
    const course = await app.course();
    const guard = await app.user();
    await prisma.surveyResponse.create({
      data: { userId: guard.id, courseId: course.id, answers: { create: [punctual, clear, repeats].map(({ id }) => ({ questionId: id, value: 1 })) } }
    });

    const items = [
      { ...clear, prompt: "¿Explica con claridad?" },
      { ...repeats, kind: "RATING" as const },
      { prompt: "¿Volverías con él?", kind: "YES_NO" as const, active: true }
    ];
    const saved = await saveQuestions(items);
    const shape = (list: SurveyQuestion[]) => list.map((question) => [question.prompt, question.kind, question.active]);
    const on = [["¿Explica con claridad?", "RATING", true], ["¿Repite lo difícil?", "RATING", true], ["¿Volverías con él?", "YES_NO", true]];
    assert.deepEqual(shape(saved).slice(0, 3), on);
    assert.equal(saved[0]!.id, clear.id);
    const off = saved.filter((question) => !question.active).map((question) => question.id);
    assert.ok(off.includes(punctual.id) && off.includes(repeats.id) && !saved.some((question) => question.id === unused.id));
    assert.equal(await prisma.surveyAnswer.count({ where: { response: { userId: guard.id } } }), 3);
    const events = () =>
      prisma.auditEvent.findMany({ where: { action: "SURVEY_CHANGED" }, orderBy: { createdAt: "asc" }, select: { summary: true } });
    const noted = await events();
    const said = [
      'Agregó "¿Repite lo difícil?" y "¿Volverías con él?".',
      'Quitó "Sin respuestas".',
      'Apagó "¿Es puntual?" y "¿Repite lo difícil?".',
      'Cambió "¿Explica claro?" por "¿Explica con claridad?".'
    ];
    assert.equal(noted.at(-1)!.summary, `Cambió las preguntas para evaluar instructores. ${said.join(" ")}`);

    // Guardar igual no se anota, y dos toques con una pregunta nueva no la duplican.
    assert.deepEqual([await saveQuestions(saved), (await events()).length], [saved, noted.length]);
    await Promise.all([1, 2].map(() => saveQuestions([...saved, { prompt: "¿Algo más?", kind: "TEXT", active: true }])));
    const { body: last } = await app.as(boss).get("/surveys/questions");
    assert.equal((last as SurveyQuestion[]).filter((question) => question.prompt === "¿Algo más?").length, 1);
    assert.equal((await app.as(boss).put("/surveys/questions", { items: [] })).status, 400);
    const teacher = app.as(await app.user({ roles: ["TEACHER"] }));
    assert.equal((await teacher.get("/surveys/questions")).status, 403);
    assert.equal((await teacher.put("/surveys/questions", { items })).status, 403);
  });
}
