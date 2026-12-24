import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/harness.js";
import { getConfig, setConfig } from "./config.js";
import { BADGES } from "./gamification.js";
import { certificateSeal, readSnapshot } from "./issue-certificate.js";
import { prepareData } from "./startup.js";

const app = await startApp();
if (app) {
  const { prisma } = app;

  test("pone al día lo que dejaron las versiones anteriores, y la segunda vez no toca nada", async () => {
    const teacher = await app.user({ roles: ["TEACHER"], email: "Luz.Mora@Pruebas.local " });
    const guard = await app.user({ name: "Ana Peña" });
    const course = await app.course({ teacherId: teacher.id });
    const [first, second] = course.lessonIds as [string, string];
    const quiz = await app.quiz(course.id);
    const old = new Date("2026-05-02T16:00:00Z");

    // Un video subido, guardado como enlace suelto y sin curso.
    const video = await prisma.asset.create({ data: { title: "clase.mp4", mimeType: "video/mp4", storageKey: "authored/a/clase.mp4" } });
    // Un documento importado que se veía sin permiso, y una imagen que ya tiene copia propia.
    const manual = await prisma.asset.create({
      data: { title: "Manual", mimeType: "application/pdf", storageKey: "2021/manual.pdf", lessonId: first }
    });
    const photo = await prisma.asset.create({
      data: {
        title: "Caseta",
        mimeType: "image/jpeg",
        storageKey: "2021/caseta.jpg",
        originalUrl: "https://sitio-anterior.example/wp-content/uploads/2021/05/caseta.jpg"
      }
    });
    await prisma.lesson.update({
      where: { id: first },
      data: {
        videoUrl: `https://api.example/assets/${video.id}/file`,
        body: '<p><img src="https://sitio-anterior.example/wp-content/uploads/2021/05/caseta-300x200.jpg" srcset="x 300w" alt="Caseta"></p>'
      }
    });
    // Una clase que se quedó sin sección.
    await prisma.lesson.update({ where: { id: second }, data: { moduleId: null } });

    const done = await app.enroll(guard.id, course.id, { status: "COMPLETED", completedAt: old, progressPercent: 100 });
    await prisma.lessonProgress.create({ data: { userId: guard.id, lessonId: first } });
    await prisma.quizAttempt.createMany({
      data: [
        { quizId: quiz.id, userId: guard.id, status: "FAILED", scorePercent: 60, startedAt: old, submittedAt: old },
        { quizId: quiz.id, userId: guard.id, status: "PASSED", scorePercent: 90, startedAt: old, submittedAt: new Date("2026-05-03T16:00:00Z") },
        { quizId: quiz.id, userId: guard.id, status: "EXPIRED", scorePercent: 20, startedAt: old, dueAt: old }
      ]
    });
    const certificate = await prisma.certificate.create({
      data: { userId: guard.id, courseId: course.id, folio: "TSC-VIEJO", verificationCode: "VIEJO-1", pdfStorageKey: "", issuedAt: old }
    });

    // A medias: vio una de dos clases y le falta el examen.
    const halfway = await app.user();
    const pending = await app.enroll(halfway.id, course.id, { progressPercent: 50 });
    await prisma.lessonProgress.create({ data: { userId: halfway.id, lessonId: first, completedAt: old } });

    // Se quedó abierto en un curso que ya se había archivado.
    const retired = await app.course({ title: "Curso viejo", status: "ARCHIVED" });
    const stuck = await app.enroll(halfway.id, retired.id);

    await prepareData();

    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: teacher.id } })).email, "luz.mora@pruebas.local");

    const lessons = await prisma.lesson.findMany({ where: { courseId: course.id }, orderBy: { position: "asc" } });
    assert.ok(lessons.every((lesson) => lesson.moduleId === course.moduleId));
    assert.equal(lessons[0]!.videoAssetId, video.id);
    assert.equal(lessons[0]!.videoUrl, null);
    assert.equal(lessons[0]!.body, `<p><img src="/assets/${photo.id}/file" alt="Caseta"></p>`);
    const storedVideo = await prisma.asset.findUniqueOrThrow({ where: { id: video.id } });
    assert.deepEqual([storedVideo.courseId, storedVideo.private], [course.id, true]);
    assert.equal((await prisma.asset.findUniqueOrThrow({ where: { id: manual.id } })).private, true);
    assert.equal((await prisma.asset.findUniqueOrThrow({ where: { id: photo.id } })).private, false);

    const accredited = await prisma.enrollment.findUniqueOrThrow({ where: { id: done.id } });
    assert.equal(accredited.accreditedAt?.toISOString(), old.toISOString());
    assert.equal(Number(accredited.scorePercent), 90);
    assert.equal(Number(accredited.lastScorePercent), 90);
    assert.equal(accredited.lastActivityAt?.toISOString(), "2026-05-03T16:00:00.000Z");
    assert.equal(Number(accredited.progressPercent), 100);
    assert.ok((await prisma.lessonProgress.findFirstOrThrow({ where: { userId: guard.id } })).completedAt);

    const attempts = await prisma.quizAttempt.findMany({ where: { userId: guard.id }, orderBy: { scorePercent: "asc" } });
    assert.deepEqual(
      attempts.map((item) => [item.status, Number(item.passingPercent), item.timedOut]),
      [
        ["FAILED", 80, true],
        ["FAILED", 80, false],
        ["PASSED", 80, false]
      ]
    );
    assert.ok(attempts[0]!.submittedAt);

    // Una clase de dos, más el examen: un tercio.
    assert.equal(Number((await prisma.enrollment.findUniqueOrThrow({ where: { id: pending.id } })).progressPercent), 33.33);

    const closed = await prisma.enrollment.findUniqueOrThrow({ where: { id: stuck.id } });
    assert.deepEqual([closed.status, closed.pauseReason], ["SUSPENDED", "COURSE_ARCHIVED"]);

    const frozen = await prisma.certificate.findUniqueOrThrow({ where: { id: certificate.id } });
    const snapshot = readSnapshot(frozen.snapshot)!;
    assert.equal(snapshot.personName, "Ana Peña");
    assert.equal(snapshot.legacy, true);
    assert.deepEqual(snapshot.signatories, []);
    assert.equal(frozen.seal, certificateSeal({ ...frozen, snapshot }));

    assert.equal(await prisma.achievement.count(), BADGES.length);
    assert.equal(await prisma.surveyQuestion.count(), 6);
    assert.equal(await prisma.jobProfile.count(), 3);
    assert.equal(await prisma.notification.count(), 0, "arreglar datos no le avisa a nadie");

    // Lo que alguien borre o cambie después se respeta.
    await prisma.surveyQuestion.deleteMany();
    await prisma.asset.update({ where: { id: manual.id }, data: { private: false } });
    await prisma.achievement.update({ where: { slug: "racha-7" }, data: { title: "Otro nombre" } });
    await prepareData();
    assert.equal(await prisma.surveyQuestion.count(), 0);
    assert.equal((await prisma.asset.findUniqueOrThrow({ where: { id: manual.id } })).private, false);
    assert.equal((await prisma.achievement.findUniqueOrThrow({ where: { slug: "racha-7" } })).title, "Siete días seguidos");
  });

  test("sella lo que se importe después, y una constancia alterada no recupera su sello", async () => {
    const [guard, course] = [await app.user({ name: "Hilda Nava" }), await app.course()];
    const imported = await prisma.certificate.create({
      data: { userId: guard.id, courseId: course.id, folio: "WP-1", verificationCode: "wp-1-a", pdfStorageKey: "" }
    });
    await prepareData();
    const sealed = await prisma.certificate.findUniqueOrThrow({ where: { id: imported.id } });
    assert.equal(sealed.seal, certificateSeal({ ...sealed, snapshot: readSnapshot(sealed.snapshot)! }));
    // Borrarle lo que decía para que se vuelva a congelar con otro nombre no la hace buena.
    await prisma.$executeRaw`UPDATE "Certificate" SET snapshot = NULL WHERE id = ${imported.id}`;
    await prepareData();
    assert.equal((await prisma.certificate.findUniqueOrThrow({ where: { id: imported.id } })).snapshot, null);
  });

  test("las listas de nombres salen en orden alfabético en español", async () => {
    for (const name of ["Zoe Abarca", "Álvaro Ríos", "ñando Peña", "Nora Díaz", "Olga Mena", "ana Sáenz"]) {
      await app.user({ name });
    }
    await prepareData();
    await prepareData();
    const people = await prisma.user.findMany({
      where: { displayName: { in: ["Zoe Abarca", "Álvaro Ríos", "ñando Peña", "Nora Díaz", "Olga Mena", "ana Sáenz"] } },
      orderBy: { displayName: "asc" }
    });
    assert.deepEqual(
      people.map((person) => person.displayName),
      ["Álvaro Ríos", "ana Sáenz", "Nora Díaz", "ñando Peña", "Olga Mena", "Zoe Abarca"]
    );
  });

  test("con las tablas de otra versión no enciende y dice qué hacer", async () => {
    await prisma.$executeRaw`ALTER TABLE "Signatory" RENAME COLUMN "name" TO "antes"`;
    await assert.rejects(prepareData(), /prisma:push/);
    await prisma.$executeRaw`ALTER TABLE "Signatory" RENAME COLUMN "antes" TO "name"`;
    await prepareData();
  });

  test("nombra a la primera persona superadministradora solo si no hay ninguna", async () => {
    const boss = await app.user({ roles: ["ADMIN"], email: "direccion@pruebas.local" });
    const other = await app.user({ roles: ["ADMIN"], email: "otra@pruebas.local" });
    const guard = await app.user({ email: "guardia-con-ese-correo@pruebas.local" });
    const roles = async (id: string) => (await prisma.userRole.findMany({ where: { userId: id } })).map((row) => row.role).sort();
    const before = getConfig();
    // Con administración ya nombrada, ponerle ese correo a la cuenta de un guardia no le da todo.
    setConfig({ ...before, superadminEmail: "guardia-con-ese-correo@pruebas.local" });
    await prepareData();
    assert.deepEqual(await roles(guard.id), ["STUDENT"]);
    setConfig({ ...before, superadminEmail: "direccion@pruebas.local" });
    await prepareData();
    assert.deepEqual(await roles(boss.id), ["ADMIN", "SUPERADMIN"]);
    setConfig({ ...before, superadminEmail: "otra@pruebas.local" });
    await prepareData();
    assert.deepEqual(await roles(other.id), ["ADMIN"]);
    setConfig(before);
  });
}
