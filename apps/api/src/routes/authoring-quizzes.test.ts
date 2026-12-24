import assert from "node:assert/strict";
import { test } from "node:test";
import type { AttemptReview, BulkQuestions, CourseEditor, ExamAnswer, ExamAttempt, QuestionEditor, QuizEditor, QuizStats } from "../contract.js";
import { forgetSettings } from "../lib/settings.js";
import { startApp, type ApiResponse, type TestUser } from "../test/harness.js";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 7)]);

const app = await startApp();
if (app) {
  const { prisma } = app;
  const teacher = await app.user({ roles: ["TEACHER"], name: "Laura Méndez" });
  const api = app.as(teacher);
  const draft = { status: "DRAFT", publishedAt: null } as const;
  const single = (prompt: string) => ({ type: "SINGLE_CHOICE", prompt, options: [{ label: "Sí", correct: true }, { label: "No" }] });

  const refused = ({ status, body }: ApiResponse) => [status, body.code];
  const editor = async (quizId: string, user = teacher): Promise<QuizEditor> => (await app.as(user).get(`/admin/quizzes/${quizId}`)).body;
  const add = async (quizId: string, question: object): Promise<QuestionEditor> => {
    const { status, body } = await api.post(`/admin/quizzes/${quizId}/questions`, question);
    assert.equal(status, 201, JSON.stringify(body));
    return body.questions.at(-1);
  };
  const change = async (question: { id: string }, changes: object): Promise<QuestionEditor> => {
    const { status, body } = await api.put(`/admin/questions/${question.id}`, changes);
    assert.equal(status, 200, JSON.stringify(body));
    return (body as QuizEditor).questions.find((item) => item.id === question.id)!;
  };
  const shown = (question: QuestionEditor) => question.options.map(({ label, correct, match }) => `${correct ? "*" : ""}${label}${match ? ` = ${match}` : ""}`);
  const prompts = (quiz: QuizEditor) => quiz.questions.map((question) => question.prompt);
  const places = async (quizId: string) =>
    (await prisma.question.findMany({ where: { quizId, archivedAt: null }, orderBy: { position: "asc" } })).map((question) => question.position);

  /** Alguien que ya vio las clases y puede presentar el examen. */
  const ready = async (course: { id: string; lessonIds: string[] }, name?: string): Promise<TestUser> => {
    const guard = await app.user(name === undefined ? {} : { name });
    await app.enroll(guard.id, course.id);
    for (const lessonId of course.lessonIds) {
      await app.as(guard).post(`/lessons/${lessonId}/complete`);
    }
    return guard;
  };
  const open = async (guard: TestUser, quizId: string): Promise<ExamAttempt> => (await app.as(guard).post("/quizzes/attempts", { quizId })).body;
  const submit = async (guard: TestUser, attempt: ExamAttempt, answers: ExamAnswer[]) =>
    (await app.as(guard).post(`/quizzes/attempts/${attempt.id}/submit`, { answers })).body;

  test("un examen nace con los valores de costumbre y no se publica vacío ni con preguntas a medias", async () => {
    await prisma.orgSetting.create({ data: { key: "exam", value: { passingPercent: 85, timeLimitMin: 12, maxAttempts: 2, lockOnFail: false } } });
    forgetSettings();
    const course = await app.course({ title: "Accesos", teacherId: teacher.id });
    const create = (body: object) => api.post(`/admin/courses/${course.id}/quizzes`, body);
    assert.deepEqual(refused(await create({ title: "Final", status: "PUBLISHED" })), [409, "INCOMPLETE"]);
    // Un doble toque hace uno solo.
    const twins = await Promise.all([create({ title: " Final " }), create({ title: "Final" })]);
    assert.deepEqual(twins.map((item) => [item.status, item.body.id]), [[201, twins[0].body.id], [201, twins[0].body.id]]);
    const { id, ...born }: QuizEditor = twins[0].body;
    assert.deepEqual(born, {
      courseId: course.id,
      courseTitle: "Accesos",
      title: "Final",
      instructions: null,
      status: "DRAFT",
      timeLimitMin: 12,
      passingPercent: 85,
      maxAttempts: 2,
      lockOnFail: false,
      shuffle: false,
      questionsPerAttempt: null,
      feedback: "TOPICS",
      hideTimer: false,
      questions: [],
      topics: [],
      attempts: 0,
      canEdit: true
    });

    // Noventa segundos se quedan en noventa segundos, y solo se toca lo que viene.
    const url = `/admin/quizzes/${id}`;
    const rules = { timeLimitMin: 1.5, shuffle: true, feedback: "FULL", hideTimer: true, maxAttempts: null, instructions: " Sin celular. " };
    const saved = (await api.put(url, rules)).body;
    assert.deepEqual(saved, { id, ...born, ...rules, instructions: "Sin celular." });
    assert.equal((await prisma.quiz.findUniqueOrThrow({ where: { id } })).timeLimitSec, 90);
    assert.deepEqual((await api.put(url, { title: "Examen final" })).body, { ...saved, title: "Examen final" });
    assert.equal((await api.put(url, { timeLimitMin: null })).body.timeLimitMin, null);
    const wrong = await api.put(url, { title: "", passingPercent: 101, maxAttempts: 0 });
    assert.deepEqual(Object.keys(wrong.body.fields).sort(), ["maxAttempts", "passingPercent", "title"]);

    const publish = () => api.put(url, { status: "PUBLISHED" });
    const empty = await publish();
    assert.deepEqual([...refused(empty), empty.body.error], [409, "INCOMPLETE", "El examen todavía no tiene preguntas. Agrega al menos una para publicarlo."]);
    const good = await add(id, single("¿Se registra a la visita?"));
    const half = await add(id, { type: "SINGLE_CHOICE", prompt: "¿Quién autoriza?", options: [{ label: "El cliente" }, { label: "Nadie" }] });
    assert.deepEqual([good.problem, half.problem], [null, "Marca cuál es la respuesta correcta."]);
    const blocked = await publish();
    assert.equal(blocked.body.error, "Todavía no se puede publicar. Revisa la pregunta 2. Marca cuál es la respuesta correcta.");
    assert.deepEqual([...refused(blocked), blocked.body.fields], [409, "INCOMPLETE", { [half.id]: "Marca cuál es la respuesta correcta." }]);
    assert.equal((await editor(id)).status, "DRAFT");

    const [client, nobody] = half.options;
    await change(half, { options: [{ ...client, correct: true, match: null }, nobody] });
    assert.equal((await publish()).body.status, "PUBLISHED");
    assert.equal((await publish()).status, 200);

    // Ya publicado, una pregunta a medias le saldría a alguien en ese momento.
    for (const call of [
      api.post(`${url}/questions`, { type: "SHORT_TEXT", prompt: "¿Con quién?", options: [] }),
      api.put(`/admin/questions/${half.id}`, { options: [client] }),
      api.put(`/admin/questions/${half.id}`, { prompt: "  " }),
      api.put(`/admin/questions/${half.id}`, { points: 0 })
    ]) {
      assert.deepEqual(refused(await call), [409, "INCOMPLETE"]);
    }
    assert.deepEqual(prompts(await editor(id)), ["¿Se registra a la visita?", "¿Quién autoriza?"]);
    await api.delete(`/admin/questions/${good.id}`);
    assert.deepEqual(refused(await api.delete(`/admin/questions/${half.id}`)), [409, "LAST_QUESTION"]);

    const events = await prisma.auditEvent.findMany({ where: { targetId: course.id }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(events.map((event) => event.summary), [
      'Hizo cambios al contenido de "Accesos".',
      'Cambió las reglas del examen "Final" de "Accesos". Tiempo: antes 12 minutos, ahora 1.5 minutos. Al reprobar: antes 2 intentos, ahora intentos sin límite.',
      'Cambió las reglas del examen "Examen final" de "Accesos". Tiempo: antes 1.5 minutos, ahora sin límite.',
      'Publicó el examen "Examen final" de "Accesos".'
    ]);
  });

  test("cada tipo de pregunta guarda lo que necesita, y cambiarla no deja basura ni mueve la correcta", async () => {
    const course = await app.course({ ...draft, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 0, status: "DRAFT" });

    const choice = await add(quiz.id, {
      type: "SINGLE_CHOICE",
      prompt: " ¿Qué haces primero? ",
      topic: "Radio ",
      points: 2,
      options: [{ label: "Correr" }, { label: " Avisar ", correct: true }, { label: "Gritar" }, { label: "  " }]
    });
    assert.deepEqual([choice.prompt, choice.topic, choice.points, choice.problem], ["¿Qué haces primero?", "Radio", 2, null]);
    assert.deepEqual(shown(choice), ["Correr", "*Avisar", "Gritar"]);
    // Quitar una opción no mueve la correcta, y las que se quedan conservan su identificador.
    const [run, warn, shout] = choice.options as [QuestionEditor["options"][number], QuestionEditor["options"][number], QuestionEditor["options"][number]];
    const shorter = await change(choice, { options: [{ id: shout.id, label: "Pedir ayuda" }, { id: warn.id, label: "Avisar", correct: true }] });
    assert.deepEqual(shorter.options.map(({ id, label, correct }) => [id, label, correct]), [[shout.id, "Pedir ayuda", false], [warn.id, "Avisar", true]]);
    // El identificador de una opción de otra pregunta no se la quita.
    const thief = await add(quiz.id, single("¿Otra?"));
    const mixed = await change(thief, { options: [{ id: warn.id, label: "Robada", correct: true }, { label: "Otra" }] });
    assert.notEqual(mixed.options[0]!.id, warn.id);
    assert.equal(await prisma.questionOption.count({ where: { id: warn.id, questionId: choice.id } }), 1);
    assert.equal(await prisma.questionOption.count({ where: { id: run.id } }), 0);

    // De una a varias son las mismas opciones. De ahí a respuesta escrita solo se queda la correcta.
    const several = await change(choice, { type: "MULTIPLE_CHOICE" });
    assert.deepEqual(several.options.map((option) => option.id), [shout.id, warn.id]);
    const written = await change(choice, { type: "SHORT_TEXT" });
    assert.deepEqual([written.type, shown(written), written.problem], ["SHORT_TEXT", ["*Avisar"], null]);
    assert.deepEqual(shown(await change(choice, { type: "TRUE_FALSE", options: [] })), ["Verdadero", "Falso"]);
    assert.equal(await prisma.questionOption.count({ where: { questionId: choice.id } }), 2);

    // Verdadero o falso siempre trae las dos, y la clave se guarda aunque llegue sola o al revés.
    const bare = await add(quiz.id, { type: "TRUE_FALSE", prompt: "El guardia firma al entrar.", options: [] });
    assert.deepEqual([shown(bare), bare.problem], [["Verdadero", "Falso"], "Marca cuál es la respuesta correcta."]);
    assert.deepEqual(shown(await change(bare, { options: [{ label: "falso", correct: true }] })), ["Verdadero", "*Falso"]);
    assert.deepEqual(shown(await change(bare, { options: [{ label: "Falso" }, { label: "Verdadero", correct: true }] })), ["*Verdadero", "Falso"]);

    const gaps = await add(quiz.id, { type: "FILL_IN_THE_BLANK", prompt: "Entrega su ___ y su ___.", options: [{ label: "radio" }] });
    assert.equal(gaps.problem, "Tiene 2 espacios y 1 respuesta: tiene que haber una por espacio.");
    assert.equal((await change(gaps, { options: [{ label: "radio" }, { label: "gafete / credencial" }] })).problem, null);
    const pairs = await add(quiz.id, { type: "MATCHING", prompt: "Relaciona", options: [{ label: "10-4", match: "Enterado" }, { label: "10-7" }] });
    assert.deepEqual([shown(pairs), pairs.problem], [["*10-4 = Enterado", "*10-7"], "Hay una pareja incompleta."]);
    const short = await add(quiz.id, { type: "ORDERING", prompt: "Ordena", options: [{ label: "Saludar" }, { label: "" }, { label: "Registrar" }] });
    assert.deepEqual([shown(short), short.problem], [["*Saludar", "*Registrar"], "Necesita al menos tres pasos por ordenar."]);
    const steps = await change(short, { options: [{ label: "Saludar" }, { label: "Pedir identificación" }, { label: "Registrar" }] });
    assert.deepEqual([shown(steps), steps.problem], [["*Saludar", "*Pedir identificación", "*Registrar"], null]);

    // Cambiar solo el tema no toca las opciones. Lo que no viene se queda igual.
    assert.deepEqual(await change(steps, { topic: "Trato", explanation: "Primero el saludo." }), { ...steps, topic: "Trato", explanation: "Primero el saludo." });
    assert.deepEqual((await editor(quiz.id)).topics, ["Radio", "Trato"]);

    // La imagen tiene que ser suya, y al quitarla se borra si nadie más la usa.
    const image = (await api.upload("/assets", { name: "plano.png", type: "image/png", bytes: PNG }, { purpose: "question", courseId: course.id })).body;
    const withImage = await change(steps, { imageAssetId: image.id });
    assert.match(withImage.imageUrl!, new RegExp(image.id));
    assert.equal((await api.put(`/admin/questions/${steps.id}`, { imageAssetId: "ajena" })).status, 400);
    await change(steps, { imageAssetId: null });
    assert.equal(await prisma.asset.count({ where: { id: image.id } }), 0);
  });

  test("lo importado se lee sin etiquetas, y guardar una cosa no daña las demás", async () => {
    const course = await app.course({ ...draft, teacherId: teacher.id });
    const old = { status: "DRAFT", maxAttempts: 0, feedbackMode: "retry", timeLimitSec: 100, instructions: "<p>Lee <b>bien</b></p>" } as const;
    const quiz = await app.quiz(course.id, { questions: 2, ...old });
    const [first, second] = quiz.questionIds as [string, string];
    await prisma.question.update({ where: { id: first }, data: { type: "OPEN_ENDED", prompt: "<p>¿Qué es <b>10-4</b>?</p>", description: "<p></p>" } });
    await prisma.question.update({ where: { id: second }, data: { type: "FILL_IN_THE_BLANK", prompt: "Se dice ___" } });
    await prisma.questionOption.deleteMany({ where: { questionId: second } });
    await prisma.questionOption.create({ data: { questionId: second, label: "Se dice {dash}", value: "x", gapMatch: "enterado", position: 1, isCorrect: true } });

    const shownQuiz = await editor(quiz.id);
    assert.deepEqual(
      [shownQuiz.maxAttempts, shownQuiz.feedback, shownQuiz.timeLimitMin, shownQuiz.instructions],
      [null, "TOPICS", 1.67, "Lee bien"]
    );
    const [open1, blank] = shownQuiz.questions as [QuestionEditor, QuestionEditor];
    assert.deepEqual([open1.type, open1.prompt, open1.description, shown(open1)], ["SHORT_TEXT", "¿Qué es 10-4?", null, ["*Correcta"]]);
    // Una pregunta abierta no se califica sola: hay que guardarla como respuesta corta.
    assert.match(open1.problem!, /no se califica sola/);
    assert.equal((await change(open1, { topic: "Radio" })).problem, open1.problem);
    assert.equal((await change(open1, { type: "SHORT_TEXT" })).problem, null);
    assert.deepEqual([shown(blank), blank.problem], [["*enterado"], null]);
    assert.deepEqual(shown(await change(blank, { prompt: "Al enterarse se dice ___" })), ["*enterado"]);

    // Abrir y guardar los mismos minutos regresa al mismo segundo.
    await api.put(`/admin/quizzes/${quiz.id}`, { timeLimitMin: shownQuiz.timeLimitMin });
    assert.equal((await prisma.quiz.findUniqueOrThrow({ where: { id: quiz.id } })).timeLimitSec, 100);
  });

  test("las preguntas se ordenan, se duplican y no se repiten por un doble toque", async () => {
    const course = await app.course({ ...draft, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 0, status: "DRAFT" });
    const url = `/admin/quizzes/${quiz.id}`;
    const twins = await Promise.all([1, 2].map(() => api.post(`${url}/questions`, single("Uno"))));
    assert.deepEqual(twins.map((item) => item.status), [201, 201]);
    const [two, three] = [await add(quiz.id, single("Dos")), await add(quiz.id, single("Tres"))];
    const [one] = (await editor(quiz.id)).questions;
    assert.deepEqual(prompts(await editor(quiz.id)), ["Uno", "Dos", "Tres"]);

    const order = (...questionIds: string[]) => api.put(`${url}/order`, { questionIds });
    assert.deepEqual(prompts((await order(three.id, one!.id, two.id)).body), ["Tres", "Uno", "Dos"]);
    for (const stale of [order(three.id, one!.id), order(three.id, one!.id, one!.id), order(three.id, one!.id, two.id, "otra")]) {
      assert.deepEqual(refused(await stale), [409, "OUTDATED"]);
    }
    const copies = await Promise.all([1, 2].map(() => api.post(`/admin/questions/${one!.id}/duplicate`)));
    assert.deepEqual(copies.map((item) => item.status), [201, 201]);
    assert.deepEqual(prompts(await editor(quiz.id)), ["Tres", "Uno", "Uno", "Dos"]);
    const copy = (await editor(quiz.id)).questions[2]!;
    await change(copy, { prompt: "Uno y medio" });
    // Sin respuestas de nadie se borra de verdad, y las demás cierran el hueco.
    assert.deepEqual(prompts((await api.delete(`/admin/questions/${one!.id}`)).body), ["Tres", "Uno y medio", "Dos"]);
    assert.deepEqual([await places(quiz.id), await prisma.question.count({ where: { quizId: quiz.id } })], [[1, 2, 3], 3]);
    assert.equal((await api.delete(`/admin/questions/${one!.id}`)).status, 404);
  });

  test("lo pegado enseña qué se entendió, y agrega solo lo que está completo", async () => {
    const course = await app.course({ ...draft, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 0, status: "DRAFT" });
    const paste = async (text: string, dryRun: boolean): Promise<BulkQuestions> =>
      (await api.post(`/admin/quizzes/${quiz.id}/bulk`, { text, dryRun })).body;
    const text = "1. ¿Qué es 10-4?\na) Enterado *\nb) Apoyo\nTema: Radio\n\n2. ¿Quién firma?\na) Ana\nb) Beto\n\n3. El radio se presta. R: Falso";
    const preview = await paste(text, true);
    assert.deepEqual(preview.questions.map(({ type, prompt, problem }) => [type, prompt, problem]), [
      ["SINGLE_CHOICE", "¿Qué es 10-4?", null],
      ["SINGLE_CHOICE", "¿Quién firma?", "Marca cuál es la respuesta correcta."],
      ["TRUE_FALSE", "El radio se presta.", null]
    ]);
    assert.deepEqual([preview.added, preview.quiz, (await editor(quiz.id)).questions], [0, null, []]);

    const added = await paste(text, false);
    assert.deepEqual([added.added, prompts(added.quiz!), added.quiz!.topics], [2, ["¿Qué es 10-4?", "El radio se presta."], ["Radio"]]);
    assert.deepEqual(added.quiz!.questions.map(shown), [["*Enterado", "Apoyo"], ["Verdadero", "*Falso"]]);
    // Sin señal el teléfono lo vuelve a mandar: no entra nada dos veces.
    assert.deepEqual([(await paste(text, false)).added, (await editor(quiz.id)).questions.length], [0, 2]);
    assert.equal((await api.post(`/admin/quizzes/${quiz.id}/bulk`, { text: "  ", dryRun: true })).status, 400);
    const many = Array.from({ length: 499 }, (_, index) => `${index + 1}. ¿Pregunta ${index + 1}?\nR: Sí`).join("\n");
    assert.deepEqual(refused(await api.post(`/admin/quizzes/${quiz.id}/bulk`, { text: many, dryRun: false })), [409, "TOO_MANY"]);
  });

  test("a un borrador entra también lo que falta corregir, en su lugar, y a uno publicado no", async () => {
    const course = await app.course({ ...draft, teacherId: teacher.id });
    const text = "1. ¿Qué es 10-4?\na) Enterado *\nb) Apoyo\n\n2. ¿Quién firma?\na) Ana\nb) Beto\n\n3. El radio se presta. R: Falso";
    const paste = async (quizId: string): Promise<BulkQuestions> =>
      (await api.post(`/admin/quizzes/${quizId}/bulk`, { text, dryRun: false, unfinished: true })).body;

    const { id } = await app.quiz(course.id, { questions: 0, status: "DRAFT" });
    const { added, quiz } = await paste(id);
    assert.deepEqual([added, prompts(quiz!)], [3, ["¿Qué es 10-4?", "¿Quién firma?", "El radio se presta."]]);
    assert.deepEqual(quiz!.questions.map((question) => question.problem), [null, "Marca cuál es la respuesta correcta.", null]);
    assert.equal((await paste(id)).added, 0);

    const published = await app.quiz(course.id, { questions: 1 });
    assert.deepEqual(prompts((await paste(published.id)).quiz!), ["Pregunta 1", "¿Qué es 10-4?", "El radio se presta."]);
  });

  test("los temas que se sugieren son los de todos los exámenes del curso, sin los archivados", async () => {
    const course = await app.course({ ...draft, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 1, topics: ["Radio"] });
    await app.quiz(course.id, { questions: 3, topics: ["radio", "Bitácora", "Accesos"], status: "DRAFT" });
    await app.quiz(course.id, { questions: 1, topics: ["Armas"], status: "ARCHIVED" });
    const elsewhere = await app.course({ ...draft, teacherId: teacher.id });
    await app.quiz(elsewhere.id, { questions: 1, topics: ["Trato"] });
    assert.deepEqual((await editor(quiz.id)).topics, ["Accesos", "Bitácora", "Radio"]);
  });

  test("al probar el examen salen siempre los últimos cambios", async () => {
    const course = await app.course({ ...draft, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 1, status: "DRAFT" });
    const probe = async (): Promise<ExamAttempt> => (await api.post("/quizzes/attempts", { quizId: quiz.id, preview: true })).body;
    const first = await probe();
    assert.equal((await probe()).id, first.id, "sin cambios sigue donde iba");
    await change({ id: quiz.questionIds[0]! }, { prompt: "¿Quién autoriza?" });
    const second = await probe();
    assert.notEqual(second.id, first.id);
    assert.deepEqual([second.preview, second.questions.map((question) => question.prompt)], [true, ["¿Quién autoriza?"]]);
  });

  test("quitar o cambiar una pregunta no toca a quien ya la contestó ni a quien la tiene enfrente", async () => {
    const course = await app.course({ lessons: 1, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 3 });
    const [one, two, three] = quiz.questionIds as [string, string, string];
    const [early, late] = [await ready(course), await ready(course)];
    const attempt = await open(early, quiz.id);

    const left: QuizEditor = (await api.delete(`/admin/questions/${two}`)).body;
    assert.deepEqual([prompts(left), await places(quiz.id)], [["Pregunta 1", "Pregunta 3"], [1, 2]]);
    const correct = quiz.right(one).selectedOptionIds[0]!;
    await change({ id: one }, { prompt: "Pregunta uno", options: [{ label: "Nueva", correct: true }, { label: "Otra" }] });
    // Termina con las tres que vio al empezar, calificadas como eran.
    assert.deepEqual((await app.as(early).get(`/quizzes/attempts/${attempt.id}`)).body.questions.length, 3);
    const result = await submit(early, attempt, [quiz.right(one), quiz.right(two), quiz.wrong(three)]);
    assert.deepEqual([result.correct, result.total, result.scorePercent], [2, 3, 66.67]);
    assert.equal(await prisma.questionOption.count({ where: { id: correct } }), 0);
    const review: AttemptReview = (await api.get(`/admin/attempts/${attempt.id}`)).body;
    assert.deepEqual(review.questions.map(({ prompt, given, expected, correct: right }) => [prompt, given, expected, right]), [
      ["Pregunta 1", "Correcta", "Correcta", true],
      ["Pregunta 2", "Correcta", "Correcta", true],
      ["Pregunta 3", "Falsa uno", "Correcta", false]
    ]);

    // Quien empieza después ve las de hoy. Otra retirada no choca de lugar con la primera.
    assert.deepEqual((await open(late, quiz.id)).questions.map((question) => question.prompt), ["Pregunta uno", "Pregunta 3"]);
    assert.equal((await api.delete(`/admin/questions/${three}`)).status, 200);
    assert.equal(await prisma.question.count({ where: { quizId: quiz.id, archivedAt: { not: null } } }), 2);
  });

  test("las estadísticas cuentan lo entregado y también lo importado, de la que más fallan a la que menos", async () => {
    const course = await app.course({ lessons: 1, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 4, topics: ["Radio", "Accesos"] });
    const [one, two, three, four] = quiz.questionIds as [string, string, string, string];
    const nothing: QuizStats = (await api.get(`/admin/quizzes/${quiz.id}/stats`)).body;
    assert.deepEqual(nothing, { attempts: 0, passed: 0, averageScore: null, averageMinutes: null, questions: [], topics: [] });

    // Una aprueba, otra reprueba y deja una en blanco. Un tercero sigue contestando.
    const [ana, beto, open3] = [await ready(course), await ready(course), await ready(course)];
    await submit(ana, await open(ana, quiz.id), [one, two, three, four].map(quiz.right));
    await submit(beto, await open(beto, quiz.id), [quiz.wrong(one), quiz.right(two), quiz.wrong(three)]);
    await open(open3, quiz.id);
    const minutes = (value: number) => ({ startedAt: new Date(Date.now() - value * 60_000), submittedAt: new Date() });
    await prisma.quizAttempt.updateMany({ where: { quizId: quiz.id, status: { not: "IN_PROGRESS" } }, data: minutes(5) });
    // Una prueba del instructor, un intento anulado y uno que se quedó abierto dos días.
    const wrongs = [one, two, three, four].map((id) => ({ questionId: id, response: quiz.wrong(id), score: 0 }));
    const extra = { quizId: quiz.id, scorePercent: 0, answers: { create: wrongs } };
    await prisma.quizAttempt.create({ data: { ...extra, userId: teacher.id, status: "FAILED", preview: true, ...minutes(1) } });
    await prisma.quizAttempt.create({ data: { ...extra, userId: beto.id, status: "VOIDED", ...minutes(1) } });
    // Lo importado nombra la opción con el número que tenía allá, y no dice si aprobó.
    await prisma.questionOption.update({ where: { id: quiz.wrong(one).selectedOptionIds[0]! }, data: { sourceId: "555" } });
    await prisma.quizAttempt.create({
      data: {
        quizId: quiz.id,
        userId: ana.id,
        status: "SUBMITTED",
        scorePercent: 90,
        ...minutes(2 * 24 * 60),
        answers: {
          create: [
            { questionId: one, response: { sourceId: "77", givenAnswer: 'a:1:{i:0;s:3:"555";}', isCorrect: false }, score: 0 },
            { questionId: two, response: { sourceId: "78", givenAnswer: "", isCorrect: false }, score: 0 }
          ]
        }
      }
    });

    const stats: QuizStats = (await api.get(`/admin/quizzes/${quiz.id}/stats`)).body;
    assert.deepEqual([stats.attempts, stats.passed, stats.averageScore, stats.averageMinutes], [3, 2, 71.6, 5]);
    assert.deepEqual(stats.questions.map((question) => [question.id, question.answered, question.correctPercent]), [
      [one, 3, 33],
      [three, 2, 50],
      [two, 2, 100],
      [four, 1, 100]
    ]);
    assert.deepEqual(stats.questions[0]!.options, [
      { label: "Correcta", correct: true, percent: 33 },
      { label: "Falsa uno", correct: false, percent: 66 },
      { label: "Falsa dos", correct: false, percent: 0 }
    ]);
    assert.deepEqual(stats.topics, [
      { topic: "Radio", correct: 2, total: 5, percent: 40 },
      { topic: "Accesos", correct: 3, total: 3, percent: 100 }
    ]);
  });

  test("revisar un intento: solo de quien le toca, ya entregado y nunca el propio", async () => {
    const course = await app.course({ lessons: 1, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 2 });
    const guard = await ready(course, "Bruno Paz");
    const manager = await app.user({ roles: ["TEACHER"] });
    const service = await app.service({ managerIds: [manager.id] });
    await prisma.serviceAssignment.create({ data: { serviceId: service.id, userId: guard.id } });
    const attempt = await open(guard, quiz.id);
    const review = (user: TestUser) => app.as(user).get(`/admin/attempts/${attempt.id}`);
    assert.deepEqual(refused(await review(teacher)), [409, "IN_PROGRESS"]);
    await submit(guard, attempt, [quiz.wrong(quiz.questionIds[0]!)]);

    const seen: AttemptReview = (await review(teacher)).body;
    assert.deepEqual([seen.person.name, seen.status, seen.scorePercent, seen.quizTitle], ["Bruno Paz", "FAILED", 0, quiz.title]);
    assert.deepEqual(seen.questions[0], {
      id: quiz.questionIds[0],
      prompt: "Pregunta 1",
      topic: null,
      correct: false,
      given: "Falsa uno",
      expected: "Correcta",
      explanation: null
    });
    assert.equal(seen.questions[1]!.given, "Sin contestar");
    assert.deepEqual((await review(manager)).body, seen);
    const stranger = await app.user({ roles: ["TEACHER"] });
    assert.deepEqual([(await review(stranger)).status, (await review(guard)).status], [404, 403]);
    // Un supervisor que también lleva el curso no saca de aquí las respuestas de su propio examen.
    await prisma.userRole.create({ data: { userId: guard.id, role: "TEACHER" } });
    assert.equal((await review(guard)).status, 404);
  });

  test("retirar un examen pone al día a la gente, y borrar uno que ya presentaron lo archiva", async () => {
    const course = await app.course({ title: "Rondines", lessons: 1, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { title: "Final", questions: 1, lockOnFail: true });
    const spare = await app.quiz(course.id, { title: "Sobrante" });
    const [passed, failed] = [await ready(course), await ready(course)];
    await submit(passed, await open(passed, quiz.id), [quiz.right(quiz.questionIds[0]!)]);
    const attempt = await open(failed, quiz.id);
    await submit(failed, attempt, [quiz.wrong(quiz.questionIds[0]!)]);
    const states = async () =>
      (await Promise.all([passed, failed].map(({ id }) => prisma.enrollment.findFirstOrThrow({ where: { userId: id } })))).map((item) => [
        item.status,
        Number(item.progressPercent),
        item.reinforcementPending
      ]);
    assert.deepEqual(await states(), [["ACTIVE", 66.67, false], ["ACTIVE", 33.33, true]]);

    // En borrador ya no cuenta. El refuerzo espera, por si se vuelve a publicar.
    assert.equal((await api.put(`/admin/quizzes/${quiz.id}`, { status: "DRAFT" })).body.status, "DRAFT");
    assert.deepEqual(await states(), [["ACTIVE", 50, false], ["ACTIVE", 50, true]]);
    // Con intentos no se borra, se archiva: sus resultados siguen ahí y el refuerzo ya no estorba.
    const archived: CourseEditor = (await api.delete(`/admin/quizzes/${quiz.id}`)).body;
    assert.deepEqual(archived.quizzes.map((item) => [item.title, item.status, item.attempts]), [["Sobrante", "PUBLISHED", 0], ["Final", "ARCHIVED", 2]]);
    assert.deepEqual(await states(), [["ACTIVE", 50, false], ["ACTIVE", 50, false]]);
    // Archivarlo otra vez no hace nada, y se puede recuperar en borrador.
    assert.equal((await api.delete(`/admin/quizzes/${quiz.id}`)).status, 200);
    assert.equal((await api.put(`/admin/quizzes/${quiz.id}`, { status: "DRAFT" })).body.status, "DRAFT");
    assert.equal((await api.delete(`/admin/quizzes/${quiz.id}`)).status, 200);
    assert.equal((await api.get(`/admin/quizzes/${quiz.id}/stats`)).body.attempts, 2);
    assert.equal((await api.get(`/admin/attempts/${attempt.id}`)).status, 200);

    // Uno sin intentos se borra, y quien solo tenía pendiente ese queda acreditado.
    const after: CourseEditor = (await api.delete(`/admin/quizzes/${spare.id}`)).body;
    assert.deepEqual(after.quizzes.map((item) => item.title), ["Final"]);
    assert.deepEqual(await states(), [["COMPLETED", 100, false], ["COMPLETED", 100, false]]);
    assert.equal((await api.delete(`/admin/quizzes/${spare.id}`)).status, 404);
    const events = await prisma.auditEvent.findMany({ where: { targetId: course.id }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(events.map((event) => event.summary).slice(1), [
      'Regresó a borrador el examen "Final" de "Rondines".',
      'Archivó el examen "Final" de "Rondines", que ya tenía 2 intentos.',
      'Regresó a borrador el examen "Final" de "Rondines".',
      'Archivó el examen "Final" de "Rondines", que ya tenía 2 intentos.',
      'Borró el examen "Sobrante" de "Rondines".'
    ]);
  });

  test("los exámenes de otra persona no se ven, y quien solo consulta no los cambia", async () => {
    const course = await app.course({ ...draft, teacherId: teacher.id });
    const quiz = await app.quiz(course.id, { questions: 2 });
    const [url, question] = [`/admin/quizzes/${quiz.id}`, `/admin/questions/${quiz.questionIds[0]}`];
    const before = await editor(quiz.id);
    const views = (user: TestUser | null) => [
      app.as(user).get(url),
      app.as(user).get(`${url}/stats`),
      app.as(user).post(`${url}/bulk`, { text: "1. ¿Uno?\nR: Sí", dryRun: true })
    ];
    const changes = (user: TestUser | null) => {
      const { post, put, delete: remove } = app.as(user);
      return [
        post(`/admin/courses/${course.id}/quizzes`, { title: "Otro" }),
        put(url, { title: "Otro" }),
        remove(url),
        post(`${url}/questions`, single("Otra")),
        put(question, { prompt: "Otra" }),
        remove(question),
        post(`${question}/duplicate`),
        put(`${url}/order`, { questionIds: quiz.questionIds }),
        post(`${url}/bulk`, { text: "1. ¿Uno?\nR: Sí", dryRun: false })
      ];
    };
    const statuses = async (calls: Array<Promise<ApiResponse>>) => [...new Set((await Promise.all(calls)).map((item) => item.status))];
    const [guard, stranger] = [await app.user(), await app.user({ roles: ["TEACHER"] })];
    const reader = await app.user({ roles: ["ADMIN"], permissions: ["PEOPLE_VIEW"] });
    for (const [user, seen, changed] of [
      [null, 401, 401],
      [guard, 403, 403],
      [stranger, 404, 404],
      [reader, 200, 403]
    ] as const) {
      assert.deepEqual([await statuses(views(user)), await statuses(changes(user))], [[seen], [changed]]);
    }
    assert.deepEqual(await editor(quiz.id), before);
    assert.deepEqual(await editor(quiz.id, reader), { ...before, canEdit: false });
  });
}
