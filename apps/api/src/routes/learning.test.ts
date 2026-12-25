import assert from "node:assert/strict";
import { test } from "node:test";
import type { CourseCard, CourseDetail, LearnerHome } from "../contract.js";
import { formatLongDate } from "../lib/time.js";
import { startApp, type ApiResponse, type TestUser } from "../test/harness.js";

const day = (days: number) => new Date(Date.now() + days * 86_400_000);

const app = await startApp();
if (app) {
  const { prisma } = app;
  const laura = await app.user({ name: "Laura Méndez", roles: ["TEACHER"] });
  const home = async (user: TestUser): Promise<LearnerHome> => (await app.as(user).get("/me/home")).body;
  const detail = async (user: TestUser, courseId: string): Promise<CourseDetail> =>
    (await app.as(user).get(`/courses/${courseId}`)).body;
  const complete = (user: TestUser, lessonId: string | undefined) => app.as(user).post(`/lessons/${lessonId}/complete`);

  test("de la primera clase a la constancia, en orden y sin puntos dobles", async () => {
    const guard = await app.user({ name: "Ramiro Fuentes" });
    const course = await app.course({ title: "Control de accesos", teacherId: laura.id });
    const [first, second] = course.lessonIds;
    await prisma.lesson.update({ where: { id: first! }, data: { videoUrl: "https://youtu.be/abcdefghijk", durationSec: 400 } });
    const file = { courseId: course.id, storageKey: "x", private: true, mimeType: "application/pdf" };
    await prisma.asset.createMany({
      data: [
        { ...file, title: "Reglamento.pdf" },
        { ...file, title: "Formato de visitas.pdf", lessonId: first! },
        { ...file, title: "Plano.pdf", lessonId: second! },
        { ...file, title: "portada.png", mimeType: "image/png", private: false }
      ]
    });
    const evidence = await prisma.asset.create({ data: { ...file, title: "Lista de asistencia.jpg", mimeType: "image/jpeg" } });
    await prisma.trainingSession.create({ data: { title: "Práctica", startsAt: day(-9), evidenceAssetId: evidence.id } });
    assert.deepEqual([(await home(guard)).next, (await home(guard)).courses], [null, []]);
    await app.enroll(guard.id, course.id);

    const start = await home(guard);
    assert.equal(start.courses[0]!.status, "NOT_STARTED");
    assert.deepEqual(start.next, {
      kind: "LESSON",
      label: "Empezar el curso",
      href: `/cursos/${course.id}/clase/${first}`,
      title: "Control de accesos",
      detail: "Te faltan 2 clases.",
      tone: "NORMAL",
      coverUrl: null
    });

    // La segunda está cerrada: dice por qué y no suelta nada de su contenido.
    const closed = { error: 'Primero termina la clase "Clase 1".', code: "LOCKED" };
    const locked = await app.as(guard).get(`/lessons/${second}`);
    assert.deepEqual([locked.status, locked.body], [409, closed]);
    const skipped = await complete(guard, second);
    assert.deepEqual([skipped.status, skipped.body], [409, closed]);
    // El teléfono sí se la puede llevar guardada, por si se queda sin señal. Eso no la abre.
    const ahead = await app.as(guard).get(`/lessons/${second}?ahead=1`);
    assert.deepEqual([ahead.status, ahead.body.body, ahead.body.done], [200, "<p>Contenido de la clase 2</p>", false]);
    assert.equal((await app.as(guard).get(`/lessons/${second}`)).status, 409);

    const { body: lesson } = await app.as(guard).get(`/lessons/${first}`);
    assert.equal(lesson.body, "<p>Contenido de la clase 1</p>");
    assert.match(lesson.video.embedUrl, /youtube-nocookie\.com\/embed\/abcdefghijk/);
    assert.deepEqual([lesson.minutes, lesson.position, lesson.total], [7, 1, 2]);
    assert.deepEqual([lesson.moduleTitle, lesson.done], ["Módulo 1", false]);
    assert.deepEqual([lesson.previous, lesson.next, lesson.exam], [null, { id: second, title: "Clase 2" }, null]);
    assert.match(lesson.documents[0].url, /\?e=\d+&s=/);
    // Los del curso y los de las clases ya abiertas, sin la portada ni la lista de asistencia.
    const documents = async () => (await detail(guard, course.id)).documents.map((item) => item.title);
    assert.deepEqual(await documents(), ["Reglamento.pdf", "Formato de visitas.pdf"]);

    const twice = await Promise.all([complete(guard, first), complete(guard, first)]);
    assert.deepEqual(twice.map((item) => item.status), [200, 200]);
    assert.deepEqual(twice.map((item) => item.body.xpDelta).sort(), [0, 10]);
    const mine = { userId: guard.id };
    const finishedAt = async () =>
      (await prisma.lessonProgress.findFirstOrThrow({ where: { ...mine, lessonId: first! } })).completedAt;
    const original = await finishedAt();
    const { xpDelta: _once, ...same } = (await complete(guard, first)).body;
    assert.deepEqual(await finishedAt(), original);
    assert.deepEqual(same, {
      progressPercent: 50,
      xpTotal: 10,
      ascendedTo: null,
      streak: 1,
      nextLessonId: second,
      examId: null,
      courseCompleted: false,
      certificateId: null
    });
    assert.deepEqual((await home(guard)).next?.label, "Seguir en la clase 2 de 2");
    assert.deepEqual(await documents(), ["Reglamento.pdf", "Formato de visitas.pdf", "Plano.pdf"]);

    const last = (await complete(guard, second)).body;
    assert.deepEqual([last.xpDelta, last.xpTotal, last.progressPercent], [250, 260, 100]);
    assert.deepEqual([last.courseCompleted, last.nextLessonId], [true, null]);
    const again = (await complete(guard, second)).body;
    assert.deepEqual([again.xpDelta, again.xpTotal], [0, 260]);
    assert.deepEqual([again.courseCompleted, again.certificateId], [true, last.certificateId]);
    assert.deepEqual(await prisma.certificate.findMany({ where: mine, select: { id: true } }), [{ id: last.certificateId }]);

    const done = await home(guard);
    assert.deepEqual([done.next?.tone, done.next?.title], ["DONE", "Vas al día"]);
    assert.equal(done.next?.detail, "Ya acreditaste tu curso. Buen trabajo.");
    assert.deepEqual(done.courses[0]!.next, { kind: "DONE", label: "Ver mi constancia", href: `/constancias/${last.certificateId}` });
    assert.deepEqual([done.summary.percent, done.rank.xp, done.streak], [100, 260, { days: 1, activeToday: true }]);
    // Sigue siendo su manual de consulta, aunque después le agreguen una clase.
    await prisma.lesson.create({ data: { courseId: course.id, title: "Nueva", slug: "nueva", position: 0 } });
    assert.equal((await app.as(guard).get(`/lessons/${second}`)).status, 200);

    // Revocada la constancia, ya no se le ofrece.
    await prisma.certificate.update({ where: { id: last.certificateId }, data: { status: "REVOKED", revokedAt: new Date() } });
    const { certificateId, next } = (await detail(guard, course.id)) satisfies CourseCard;
    assert.deepEqual([certificateId, next.label], [null, "Repasar el curso"]);
  });

  test("con las clases vistas falta el examen, y así se dice", async () => {
    const guard = await app.user();
    const course = await app.course({ requiresSession: true });
    const quiz = await app.quiz(course.id, { title: "Examen final" });
    await app.quiz(course.id, { title: "Borrador", status: "DRAFT" });
    await app.enroll(guard.id, course.id, { expiresAt: day(20) });
    await complete(guard, course.lessonIds[0]);
    const half = (await home(guard)).next!;
    assert.equal(half.label, "Seguir en la clase 2 de 2");
    assert.equal(half.detail, `Tienes hasta el ${formatLongDate(day(20))}. Te falta 1 clase y el examen.`);

    const waiting = (await complete(guard, course.lessonIds[1])).body;
    assert.deepEqual([waiting.examId, waiting.progressPercent, waiting.courseCompleted], [null, 66.67, false]);
    const wait = await home(guard);
    assert.deepEqual([wait.courses[0]!.status, wait.courses[0]!.exams], ["WAITING_SESSION", 1]);
    assert.deepEqual(
      [wait.next?.label, wait.next?.detail],
      ["Espera tu capacitación en sitio", "Tu supervisor te va a decir cuándo es. Después se abre tu examen."]
    );
    await prisma.trainingSession.create({
      data: { title: "Práctica", courseId: course.id, startsAt: day(2), attendances: { create: { userId: guard.id } } }
    });
    const called = await home(guard);
    assert.match(called.next!.detail, /^Es el \d+ de \w+ a las .+ [ap]\.m\. Después se abre tu examen\.$/);
    assert.equal(called.sessions[0]!.title, "Práctica");

    await prisma.enrollment.updateMany({ where: { userId: guard.id }, data: { trainedAt: new Date() } });
    const ready = await detail(guard, course.id);
    assert.deepEqual(ready.next, { kind: "EXAM_READY", label: "Presentar el examen", href: `/examen/${quiz.id}` });
    assert.deepEqual(ready.examList.map((exam) => [exam.title, exam.state]), [["Examen final", "READY"]]);
    assert.equal((await complete(guard, course.lessonIds[1])).body.examId, quiz.id);
    assert.deepEqual((await app.as(guard).get(`/lessons/${course.lessonIds[1]}`)).body.exam, { id: quiz.id, title: "Examen final" });
  });

  test("un examen que se venció con el teléfono apagado ya sale calificado al volver a entrar", async () => {
    const course = await app.course({ lessons: 0 });
    const quiz = await app.quiz(course.id, { lockOnFail: true });
    const screens = [
      async (user: TestUser) => (await home(user)).courses[0]!,
      async (user: TestUser): Promise<CourseCard> => (await app.as(user).get("/me/courses")).body[0],
      (user: TestUser) => detail(user, course.id)
    ];
    for (const screen of screens) {
      const guard = await app.user();
      await app.enroll(guard.id, course.id);
      const { body: attempt } = await app.as(guard).post("/quizzes/attempts", { quizId: quiz.id });
      assert.deepEqual((await screen(guard)).next, { kind: "EXAM_OPEN", label: "Seguir el examen", href: `/examen/${quiz.id}` });
      await prisma.quizAttempt.update({ where: { id: attempt.id }, data: { dueAt: day(-1) } });
      const card = await screen(guard);
      assert.deepEqual([card.status, card.next.label], ["REINFORCEMENT", "En refuerzo: tu supervisor te va a buscar"]);
    }
  });

  test("dos últimas clases a la vez acreditan una sola vez, y una clase abierta sin terminar no cuenta", async () => {
    const course = await app.course();
    // Las dos clases quedaron abiertas de una vuelta anterior, y hoy ya habían estudiado.
    const guards = await Promise.all(
      Array.from({ length: 5 }, async () => {
        const guard = await app.user({ currentStreak: 3, lastActiveDate: new Date() });
        await app.enroll(guard.id, course.id);
        await prisma.lessonProgress.createMany({
          data: course.lessonIds.map((lessonId) => ({ userId: guard.id, lessonId, lastSeenAt: day(-400) }))
        });
        return guard;
      })
    );
    const before = await detail(guards[0]!, course.id);
    assert.equal(before.lessonsDone, 0);
    assert.ok(before.modules[0]!.lessons.every((lesson) => !lesson.done && !lesson.locked));

    const answers = await Promise.all(
      guards.map((guard) => Promise.all(course.lessonIds.map((lessonId) => complete(guard, lessonId))))
    );
    for (const both of answers) {
      assert.deepEqual(both.map((item) => [item.status, item.body.streak]), [[200, 3], [200, 3]]);
      assert.deepEqual(both.map((item) => item.body.progressPercent).sort(), [100, 50]);
      assert.equal(both.reduce((sum, item) => sum + item.body.xpDelta, 0), 260);
    }
    for (const guard of guards) {
      assert.equal(await prisma.certificate.count({ where: { userId: guard.id } }), 1);
      assert.equal(await prisma.notification.count({ where: { userId: guard.id } }), 1);
    }
  });

  test("en pausa, sin publicar o con otro curso pendiente no se abre nada, y fuera de plazo sí", async () => {
    const guard = await app.user();
    const before = await app.course({ title: "Uso de radio" });
    const course = await app.course({ title: "Rondines" });
    const [first, second] = course.lessonIds;
    await prisma.asset.create({ data: { courseId: course.id, title: "Ruta.pdf", storageKey: "x", private: true } });
    await prisma.coursePrerequisite.create({ data: { courseId: course.id, requiresId: before.id } });
    await app.enroll(guard.id, course.id, { expiresAt: day(-3) });
    const closed = async (reason: RegExp, [open, finish] = [first, first]) => {
      const answers = [
        await app.as(guard).get(`/lessons/${open}`),
        await app.as(guard).get(`/lessons/${open}?ahead=1`),
        await complete(guard, finish)
      ];
      for (const response of answers) {
        assert.deepEqual([response.status, response.body.code, Object.keys(response.body)], [409, "LOCKED", ["error", "code"]]);
        assert.match(response.body.error, reason);
      }
      const card = await detail(guard, course.id);
      assert.deepEqual([card.documents, card.modules[0]!.lessons.every((lesson) => lesson.locked)], [[], true]);
      return card;
    };

    const alone = await closed(/^Primero acredita "Uso de radio"\./);
    assert.deepEqual([alone.locked, alone.next], [true, { kind: "CLOSED", label: 'Primero termina "Uso de radio"', href: `/cursos/${course.id}` }]);
    assert.match(alone.lockReason!, /Pídele a tu supervisor que te lo asigne\.$/);
    assert.deepEqual(alone.prerequisites.map((item) => [item.title, item.done]), [["Uso de radio", false]]);
    await app.enroll(guard.id, before.id);
    const listed = await closed(/^Primero acredita "Uso de radio"\.$/);
    assert.equal(listed.next.href, `/cursos/${before.id}`);
    // Haberlo acreditado una vez basta, aunque ya haya vencido.
    await prisma.enrollment.updateMany({
      where: { courseId: before.id },
      data: { status: "COMPLETED", accreditedAt: day(-400), accreditedUntil: day(-30) }
    });

    const late = await detail(guard, course.id);
    assert.deepEqual([late.status, late.overdue, late.daysLeft], ["OVERDUE", true, -3]);
    assert.deepEqual([late.locked, late.next.label], [false, "Empezar el curso"]);
    assert.equal((await complete(guard, first)).status, 200);

    // La pausa cierra hasta lo que ya había visto.
    await prisma.enrollment.updateMany({ where: { userId: guard.id, courseId: course.id }, data: { status: "SUSPENDED" } });
    const paused = await closed(/^Tu curso está en pausa\. Pregúntale a tu supervisor\.$/, [first, second]);
    assert.deepEqual([paused.status, paused.next.label, paused.overdue, paused.daysLeft], ["SUSPENDED", "En pausa", false, null]);

    await prisma.enrollment.updateMany({ where: { userId: guard.id, courseId: course.id }, data: { status: "ACTIVE" } });
    await prisma.course.update({ where: { id: course.id }, data: { status: "ARCHIVED" } });
    assert.match((await complete(guard, second)).body.error, /^Este curso no está disponible por ahora/);
    assert.equal((await detail(guard, course.id)).next.label, "No disponible por ahora");
  });

  test("cada quien abre lo suyo, y el personal lo ve en vista previa sin dejar huella", async () => {
    const course = await app.course({ teacherId: laura.id, status: "DRAFT" });
    await app.quiz(course.id, { status: "DRAFT" });
    const [first, second] = course.lessonIds;
    const guard = await app.user();
    const otherTeacher = await app.user({ roles: ["TEACHER"] });
    for (const user of [guard, otherTeacher]) {
      const answers: ApiResponse[] = [
        await app.as(user).get(`/courses/${course.id}`),
        await app.as(user).get(`/lessons/${first}`),
        await complete(user, first),
        await app.as(user).post(`/courses/${course.id}/renew`),
        await app.as(user).post(`/courses/${course.id}/review`, { rating: 5 })
      ];
      assert.deepEqual(answers.map((item) => item.status), [404, 404, 404, 404, 404]);
      // La clase ajena contesta lo mismo que la que no existe.
      assert.deepEqual(answers[1]!.body, (await app.as(user).get("/lessons/no-existe")).body);
    }
    const admin = await app.user({ roles: ["ADMIN"] });
    for (const user of [laura, admin]) {
      const card = await detail(user, course.id);
      assert.deepEqual([card.preview, card.next.label], [true, "Ver la primera clase"]);
      assert.deepEqual([card.status, card.canRenew], ["NOT_STARTED", false]);
      assert.ok(card.modules[0]!.lessons.every((lesson) => !lesson.locked));
      assert.equal((await app.as(user).get(`/lessons/${second}`)).body.preview, true);
      const answer = (await complete(user, first)).body;
      assert.deepEqual([answer.xpDelta, answer.progressPercent, answer.nextLessonId, answer.examId], [0, 0, second, null]);
      assert.equal((await complete(user, second)).body.examId, card.examList[0]!.id);
      assert.equal((await app.as(user).post(`/courses/${course.id}/renew`)).status, 403);
      assert.equal((await app.as(user).post(`/courses/${course.id}/review`, { rating: 5 })).status, 403);
    }
    assert.deepEqual([await prisma.lessonProgress.count({ where: { lessonId: first! } }), (await home(laura)).courses], [0, []]);

    // Quien enseña también se capacita: con el curso asignado cuenta de verdad.
    await prisma.course.update({ where: { id: course.id }, data: { status: "PUBLISHED" } });
    await app.enroll(laura.id, course.id);
    assert.equal((await detail(laura, course.id)).preview, false);
    assert.equal((await app.as(laura).get(`/lessons/${second}`)).status, 409);
    assert.equal((await complete(laura, first)).body.xpDelta, 10);

    // Si pide la vista previa, no sale su avance. A quien solo lo lleva no le cambia nada.
    const seen = (await app.as(laura).get(`/courses/${course.id}?preview=1`)).body;
    assert.deepEqual([seen.preview, seen.lessonsDone, seen.modules[0].lessons.map((lesson: { locked: boolean }) => lesson.locked)], [true, 0, [false, false]]);
    assert.deepEqual([(await app.as(laura).get(`/lessons/${first}?preview=1`)).body].map((lesson) => [lesson.preview, lesson.done]), [[true, false]]);
    const rita = await app.user();
    await app.enroll(rita.id, course.id);
    assert.equal((await app.as(rita).get(`/courses/${course.id}?preview=1`)).body.preview, false);
    assert.equal((await app.as(rita).get(`/lessons/${second}?preview=1`)).status, 409);
  });

  test("el inicio pone primero lo que corre prisa y dice quién lo va a reforzar", async () => {
    const guard = await app.user({ name: "Elena Robles" });
    const add = async (title: string, data: Parameters<typeof app.enroll>[2] = {}) => {
      const course = await app.course({ title, certificateValidityMonths: 12 });
      await app.enroll(guard.id, course.id, data);
      return course;
    };
    const accredited = { status: "COMPLETED", progressPercent: 100, accreditedAt: day(-100) } as const;
    await add("Acreditado", { ...accredited, accreditedUntil: day(200) });
    await add("Por renovar", { ...accredited, accreditedUntil: day(10) });
    await add("En pausa", { status: "SUSPENDED" });
    await add("Nuevo");
    await add("Seguido", { lastActivityAt: day(-1), progressPercent: 50 });
    await add("Más reciente", { lastActivityAt: new Date(), progressPercent: 50 });
    await add("Vence pronto", { expiresAt: day(3) });
    await add("Caduca pronto", { ...accredited, accreditedUntil: day(2) });
    await add("Atrasado", { expiresAt: day(-10) });
    await add("Vencido", { ...accredited, accreditedUntil: day(-5) });

    const attempt = async (courseId: string, data: { status: "FAILED" | "IN_PROGRESS"; cycle?: number }) => {
      const quiz = await app.quiz(courseId, { title: "Examen final", lockOnFail: true });
      const { id } = await prisma.quizAttempt.create({ data: { quizId: quiz.id, userId: guard.id, dueAt: day(1), ...data } });
      return { userId: guard.id, courseId, quizId: quiz.id, attemptId: id };
    };
    const failing = await add("Reprobado", { reinforcementPending: true, cycle: 2 });
    await prisma.lesson.deleteMany({ where: { courseId: failing.id } });
    const topics = (topic: string) => [{ topic, correct: 1, total: 4, percent: 25 }];
    const failed = await attempt(failing.id, { status: "FAILED", cycle: 2 });
    await prisma.reinforcement.create({ data: { ...failed, attemptId: null, cycle: 1, topics: topics("De la vuelta anterior") } });
    await prisma.reinforcement.create({ data: { ...failed, cycle: 2, topics: topics("Bitácora"), assigneeId: laura.id } });
    const closed = await add("Cerrado", { expiresAt: day(1) });
    await prisma.coursePrerequisite.create({ data: { courseId: closed.id, requiresId: failing.id } });
    const released = await add("Otra oportunidad");
    await prisma.lesson.deleteMany({ where: { courseId: released.id } });
    const second = await attempt(released.id, { status: "FAILED" });
    await prisma.reinforcement.create({ data: { ...second, topics: topics("Accesos"), status: "RELEASED" } });

    const order = async () => (await home(guard)).courses.map((course) => course.title);
    const calm = [
      "Atrasado",
      "Vencido",
      "Caduca pronto",
      "Vence pronto",
      "Otra oportunidad",
      "Más reciente",
      "Seguido",
      "Nuevo",
      "Reprobado",
      "Cerrado",
      "En pausa",
      "Por renovar",
      "Acreditado"
    ];
    assert.deepEqual(await order(), calm);
    const next = (await home(guard)).next!;
    assert.deepEqual([next.title, next.tone], ["Atrasado", "WARN"]);
    assert.equal(
      next.detail,
      `Tu plazo terminó el ${formatLongDate(day(-10))}, pero todavía puedes acabar el curso. Te faltan 2 clases.`
    );

    const running = await add("Con reloj");
    const { quizId } = await attempt(running.id, { status: "IN_PROGRESS" });
    const urgent = await home(guard);
    assert.deepEqual([urgent.next?.label, urgent.next?.tone, urgent.next?.href], ["Seguir el examen", "WARN", `/examen/${quizId}`]);
    assert.deepEqual(urgent.courses.map((course) => course.title), ["Con reloj", ...calm]);
    assert.deepEqual((await app.as(guard).get("/me/courses")).body, urgent.courses);
    assert.deepEqual([urgent.summary.assigned, urgent.summary.accredited, urgent.summary.overdue], [13, 3, 1]);
    assert.deepEqual(urgent.expiring.map((item) => [item.title, item.daysLeft]), [["Caduca pronto", 2], ["Por renovar", 10]]);

    const stuck = await detail(guard, failing.id);
    assert.deepEqual([stuck.status, stuck.next.label], ["REINFORCEMENT", "En refuerzo: lo verá contigo Laura Méndez"]);
    assert.deepEqual(stuck.reinforcement?.topics.map((item) => item.topic), ["Bitácora"]);
    assert.deepEqual([stuck.reinforcement?.assigneeName, stuck.examList[0]!.state], ["Laura Méndez", "REINFORCEMENT"]);
    const retry = await detail(guard, released.id);
    assert.deepEqual([retry.next.label, retry.reinforcement], ["Volver a presentar el examen", null]);
  });
}
