/**
 * Lo que se deja listo al encender la API:
 *
 *  - Lo que la plataforma necesita para funcionar: insignias, preguntas para evaluar
 *    instructores, puestos y una persona superadministradora.
 *  - Arreglos, una sola vez, de lo que guardaron versiones anteriores y la importación.
 *
 * Los arreglos hechos se anotan en la base, así que encender de nuevo no los repite, salvo los
 * que llevan `always`. Si alguno falla se registra y la API enciende de todos modos. No avisan
 * a nadie, no acreditan a nadie y no borran nada.
 *
 * Lo único que impide encender es que la base no tenga las tablas de esta versión.
 */
import { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyBaseLogger } from "fastify";
import { getConfig } from "./config.js";
import { BADGES } from "./gamification.js";
import { unprovenAccreditations } from "./imported-accreditations.js";
import { buildSnapshot, certificateSeal } from "./issue-certificate.js";
import type { Db } from "./notify.js";

const DONE_KEY = "startup";

const FIRST_SURVEY: Prisma.SurveyQuestionCreateManyInput[] = [
  { prompt: "¿Qué tan claro te explicaron el tema?", kind: "RATING" },
  { prompt: "¿Lo que aprendiste te sirve para tu servicio?", kind: "RATING" },
  { prompt: "¿Qué tanto domina el tema quien te capacitó?", kind: "RATING" },
  { prompt: "¿Te resolvieron tus dudas?", kind: "YES_NO" },
  { prompt: "¿Te trataron con respeto?", kind: "YES_NO" },
  { prompt: "¿Qué mejorarías de esta capacitación?", kind: "TEXT" }
];

const FIRST_PROFILES: Prisma.JobProfileCreateManyInput[] = [
  { level: 1, name: "Guardia", description: "Cuida su puesto, conoce sus consignas y reporta a tiempo." },
  { level: 2, name: "Jefe de turno", description: "Coordina a los guardias de su turno y responde por las consignas." },
  { level: 3, name: "Jefe de servicio", description: "Responde por todo el servicio ante TSC y ante el cliente." }
];

/** Los nombres quedan guardados: para corregir un arreglo ya hecho se agrega otro. */
const STEPS: Array<{ name: string; run: (tx: Db) => Promise<number>; always?: true }> = [
  { name: "survey-questions", run: firstSurvey },
  { name: "job-profiles", run: firstProfiles },
  { name: "emails-lowercase", run: lowercaseEmails },
  { name: "lessons-in-modules", run: lessonsInModules },
  { name: "lesson-videos", run: lessonVideos },
  { name: "old-image-links", run: oldImageLinks },
  { name: "private-files", run: privateFiles },
  { name: "lesson-dates", run: lessonDates },
  { name: "attempt-rules", run: attemptRules },
  { name: "accreditations", run: accreditations },
  { name: "progress-with-exams", run: progressWithExams },
  // Se puede importar otra vez con la plataforma ya andando, y esas constancias llegan sin sello.
  { name: "certificate-snapshots", run: certificateSnapshots, always: true },
  { name: "archived-courses", run: archivedCourses }
];

export async function prepareData(log?: Pick<FastifyBaseLogger, "info" | "warn" | "error">): Promise<void> {
  const prisma = getPrisma();
  await assertTables();
  try {
    await spanishOrder(log);
  } catch (error) {
    log?.error({ err: error }, "No se pudo poner el orden alfabético en español");
  }
  for (const step of STEPS) {
    try {
      const changed = await prisma.$transaction(
        async (tx) => {
          // Si encienden dos copias de la API a la vez, la segunda espera y ya no repite.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(734502)`;
          const row = await tx.orgSetting.findUnique({ where: { key: DONE_KEY } });
          const done = Array.isArray(row?.value) ? (row.value as string[]) : [];
          const before = done.includes(step.name);
          if (before && !step.always) {
            return null;
          }
          const count = await step.run(tx);
          if (!before) {
            const value = [...done, step.name];
            await tx.orgSetting.upsert({ where: { key: DONE_KEY }, create: { key: DONE_KEY, value }, update: { value } });
          }
          return count;
        },
        { maxWait: 30_000, timeout: 300_000 }
      );
      if (changed) {
        log?.info({ step: step.name, changed }, "Datos puestos al día");
      }
    } catch (error) {
      log?.error({ step: step.name, err: error }, "No se pudo poner al día una parte de los datos");
    }
  }
  try {
    await syncBadges();
    await ensureSuperadmin(log);
    const unproven = (await unprovenAccreditations()).length;
    if (unproven > 0) {
      log?.warn(
        { unproven },
        "Hay personas que la importación dejó como acreditadas sin constancia, examen ni clases. Para revisarlas: node dist/scripts/review-imported.js"
      );
    }
  } catch (error) {
    log?.error({ err: error }, "No se pudo terminar de preparar la plataforma");
  }
}

// ---------------------------------------------------------------------------
// Siempre
// ---------------------------------------------------------------------------

/** Con tablas de otra versión fallaría casi todo, a medias y sin decir por qué. */
async function assertTables(): Promise<void> {
  const prisma = getPrisma() as unknown as Record<string, { findFirst: () => Promise<unknown> }>;
  for (const { name } of Prisma.dmmf.datamodel.models) {
    try {
      await prisma[name.charAt(0).toLowerCase() + name.slice(1)]!.findFirst();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2021", "P2022"].includes(error.code)) {
        throw new Error(
          `La base de datos no tiene las tablas de esta versión (falta algo en ${name}). Ponla al día con "pnpm prisma:push", o en el servidor como dice docs/PUBLICAR.md.`
        );
      }
      throw error;
    }
  }
}

async function syncBadges(): Promise<void> {
  const prisma = getPrisma();
  const stored = new Map((await prisma.achievement.findMany()).map((item) => [item.slug, item]));
  for (const { slug, ...badge } of BADGES) {
    const current = stored.get(slug);
    if (!current || current.title !== badge.title || current.description !== badge.description || current.points !== badge.points) {
      await prisma.achievement.upsert({ where: { slug }, create: { slug, ...badge }, update: badge });
    }
  }
}

/** Las listas salen ordenadas por estos nombres. */
const NAMES = [
  { table: "User", column: "displayName" },
  { table: "Course", column: "title" },
  { table: "Service", column: "name" },
  { table: "Client", column: "name" },
  { table: "JobProfile", column: "name" }
];

/** Orden alfabético en español. El de la base pone Álvaro después de Zoe, y ana después de Zoe también. */
async function spanishOrder(log?: Pick<FastifyBaseLogger, "info" | "warn">): Promise<void> {
  const prisma = getPrisma();
  const available = await prisma.$queryRaw<unknown[]>`SELECT 1 FROM pg_collation WHERE collname = 'es-x-icu'`;
  if (available.length === 0) {
    log?.warn("La base de datos no trae el orden alfabético en español. Los nombres con acento salen al final de las listas.");
    return;
  }
  const sorted = await prisma.$queryRaw<Array<{ table: string; column: string }>>`
    SELECT table_name AS "table", column_name AS "column" FROM information_schema.columns
    WHERE table_schema = current_schema() AND collation_name = 'es-x-icu'`;
  const missing = NAMES.filter((name) => !sorted.some((item) => item.table === name.table && item.column === name.column));
  if (missing.length === 0) {
    return;
  }
  for (const { table, column } of missing) {
    await prisma.$executeRawUnsafe(`ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE text COLLATE "es-x-icu"`);
  }
  // Las conexiones que ya estaban abiertas recuerdan la columna como era y fallarían. Las siguientes son nuevas.
  await prisma.$disconnect();
  log?.info({ changed: missing.length }, "Las listas quedaron en orden alfabético en español");
}

/**
 * Sin nadie con ese rol no hay quien nombre administradores. Se toma el correo de SUPERADMIN_EMAIL.
 * Si ya hay administración, tiene que ser una de esas cuentas: el correo de las demás lo cambia
 * mucha gente, y bastaría con ponérselo a una para quedarse con todo.
 */
async function ensureSuperadmin(log?: Pick<FastifyBaseLogger, "info" | "warn">): Promise<void> {
  const prisma = getPrisma();
  const has = await prisma.userRole.count({ where: { role: "SUPERADMIN", user: { status: "ACTIVE" } } });
  if (has > 0) {
    return;
  }
  const email = getConfig().superadminEmail;
  const admins = { status: "ACTIVE", roles: { some: { role: "ADMIN" } } } satisfies Prisma.UserWhereInput;
  const person = email
    ? await prisma.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" }, ...((await prisma.user.count({ where: admins })) > 0 ? admins : {}) },
        select: { id: true, displayName: true }
      })
    : null;
  if (!person) {
    log?.warn("No hay superadministrador. Pon en SUPERADMIN_EMAIL el correo de una cuenta de administración y vuelve a encender la API.");
    return;
  }
  await prisma.userRole.createMany({ data: [{ userId: person.id, role: "SUPERADMIN" }], skipDuplicates: true });
  await prisma.auditEvent.create({
    data: {
      actorId: null,
      action: "USER_ROLE_GRANTED",
      summary: `Nombró superadministrador a ${person.displayName}, porque no había ninguno.`,
      targetType: "USER",
      targetId: person.id
    }
  });
  log?.info("Se nombró al primer superadministrador");
}

// ---------------------------------------------------------------------------
// Una sola vez
// ---------------------------------------------------------------------------

async function firstSurvey(tx: Db): Promise<number> {
  if ((await tx.surveyQuestion.count()) > 0) {
    return 0;
  }
  const { count } = await tx.surveyQuestion.createMany({ data: FIRST_SURVEY.map((item, position) => ({ ...item, position })) });
  return count;
}

async function firstProfiles(tx: Db): Promise<number> {
  if ((await tx.jobProfile.count()) > 0) {
    return 0;
  }
  return (await tx.jobProfile.createMany({ data: FIRST_PROFILES })).count;
}

/** La entrada compara en minúsculas. Si dos cuentas solo difieren en eso, no se toca ninguna. */
function lowercaseEmails(tx: Db): Promise<number> {
  return tx.$executeRaw`
    UPDATE "User" u SET email = lower(trim(u.email))
    WHERE u.email <> lower(trim(u.email))
      AND NOT EXISTS (SELECT 1 FROM "User" o WHERE o.id <> u.id AND lower(trim(o.email)) = lower(trim(u.email)))`;
}

/** Una clase sin sección no se veía en ningún lado, pero sí contaba para terminar el curso. */
async function lessonsInModules(tx: Db): Promise<number> {
  const orphans = await tx.lesson.findMany({ where: { moduleId: null }, select: { courseId: true }, distinct: ["courseId"] });
  let moved = 0;
  for (const { courseId } of orphans) {
    const last = await tx.courseModule.findFirst({ where: { courseId }, orderBy: { position: "desc" }, select: { id: true } });
    const target = last ?? (await tx.courseModule.create({ data: { courseId, title: "Contenido", position: 1 } }));
    moved += (await tx.lesson.updateMany({ where: { courseId, moduleId: null }, data: { moduleId: target.id } })).count;
  }
  return moved;
}

/** Los videos subidos se guardaban como un enlace suelto y nadie más que administración los podía ver. */
async function lessonVideos(tx: Db): Promise<number> {
  const linked = await tx.$executeRaw`
    UPDATE "Lesson" l
    SET "videoAssetId" = a.id, "videoUrl" = NULL, "videoEmbed" = NULL, "videoProvider" = NULL
    FROM "Asset" a
    WHERE l."videoAssetId" IS NULL
      AND a.id = substring(concat_ws(' ', l."videoEmbed", l."videoUrl") from '/assets/([A-Za-z0-9_-]+)/')`;
  const attached = await tx.$executeRaw`
    UPDATE "Lesson" l
    SET "videoAssetId" = (
      SELECT a.id FROM "Asset" a WHERE a."lessonId" = l.id AND a."mimeType" LIKE 'video/%' ORDER BY a."createdAt" LIMIT 1
    )
    WHERE l."videoAssetId" IS NULL
      AND coalesce(l."videoUrl", '') = '' AND coalesce(l."videoEmbed", '') = ''
      AND EXISTS (SELECT 1 FROM "Asset" a WHERE a."lessonId" = l.id AND a."mimeType" LIKE 'video/%')`;
  await tx.$executeRaw`
    UPDATE "Asset" a SET "courseId" = l."courseId", "lessonId" = NULL
    FROM "Lesson" l WHERE l."videoAssetId" = a.id`;
  return linked + attached;
}

/** Imágenes de clases importadas que seguían pidiéndose al sitio anterior, si ya hay copia propia. */
async function oldImageLinks(tx: Db): Promise<number> {
  const lessons = await tx.lesson.findMany({
    where: { body: { contains: "/wp-content/uploads/" } },
    select: { id: true, body: true }
  });
  if (lessons.length === 0) {
    return 0;
  }
  const images = await tx.asset.findMany({
    where: { originalUrl: { not: null }, mimeType: { startsWith: "image/" } },
    select: { id: true, originalUrl: true }
  });
  // El sitio anterior servía cada imagen en varios tamaños: foto-300x200.jpg es foto.jpg.
  const fileKey = (address: string) =>
    decodeURI(address)
      .replace(/^https?:\/\/[^/]+/i, "")
      .replace(/[?#].*$/, "")
      .replace(/-\d+x\d+(?=\.\w+$)/, "")
      .toLowerCase();
  const byFile = new Map(images.map((image) => [fileKey(image.originalUrl!), image.id]));
  let changed = 0;
  for (const lesson of lessons) {
    const body = lesson
      .body!.replace(/\ssrcset="[^"]*"/gi, "")
      .replace(/(\ssrc=")([^"]*\/wp-content\/uploads\/[^"]+)"/gi, (whole, start: string, address: string) => {
        const id = byFile.get(safely(fileKey, address));
        return id ? `${start}/assets/${id}/file"` : whole;
      });
    if (body !== lesson.body) {
      await tx.lesson.update({ where: { id: lesson.id }, data: { body } });
      changed += 1;
    }
  }
  return changed;
}

function safely(work: (value: string) => string, value: string): string {
  try {
    return work(value);
  } catch {
    return value;
  }
}

/** Documentos y videos de un curso: solo con enlace firmado. Las imágenes siguen abiertas. */
function privateFiles(tx: Db): Promise<number> {
  return tx.$executeRaw`
    UPDATE "Asset" SET private = true
    WHERE NOT private AND ("courseId" IS NOT NULL OR "lessonId" IS NOT NULL)
      AND coalesce("mimeType", '') NOT LIKE 'image/%'`;
}

/** Clases importadas de un curso ya terminado, sin la fecha en que se vieron. */
function lessonDates(tx: Db): Promise<number> {
  return tx.$executeRaw`
    UPDATE "LessonProgress" p SET "completedAt" = coalesce(p."lastSeenAt", e."completedAt", e."enrolledAt")
    FROM "Lesson" l, "Enrollment" e
    WHERE l.id = p."lessonId" AND e."userId" = p."userId" AND e."courseId" = l."courseId"
      AND p."completedAt" IS NULL AND e.status = 'COMPLETED'`;
}

/** Mínimo con el que se presentó cada examen, y los dos estados que ya no se usan. */
async function attemptRules(tx: Db): Promise<number> {
  const filled = await tx.$executeRaw`
    UPDATE "QuizAttempt" a SET "passingPercent" = coalesce(
      CASE WHEN jsonb_typeof(a."rulesSnapshot" -> 'passingScorePercent') = 'number'
           THEN (a."rulesSnapshot" ->> 'passingScorePercent')::numeric END,
      nullif(q."passingScorePercent", 0),
      80)
    FROM "Quiz" q WHERE q.id = a."quizId" AND a."passingPercent" IS NULL`;
  await tx.$executeRaw`
    UPDATE "QuizAttempt" SET
      "timedOut" = "timedOut" OR status = 'EXPIRED',
      "submittedAt" = coalesce("submittedAt", "dueAt", "startedAt"),
      status = (CASE WHEN status = 'SUBMITTED' AND "scorePercent" >= "passingPercent" THEN 'PASSED' ELSE 'FAILED' END)::"AttemptStatus"
    WHERE status IN ('SUBMITTED', 'EXPIRED')`;
  return filled;
}

/** Fecha y calificación con la que acreditó cada quien, última calificación y última actividad. */
async function accreditations(tx: Db): Promise<number> {
  const dated = await tx.$executeRaw`
    UPDATE "Enrollment" SET "accreditedAt" = coalesce("completedAt", "enrolledAt")
    WHERE status = 'COMPLETED' AND "accreditedAt" IS NULL`;
  await tx.$executeRaw`
    UPDATE "Enrollment" e SET "scorePercent" = s.score
    FROM (
      SELECT b."userId", b."courseId", round(avg(b.best), 2) AS score
      FROM (
        SELECT a."userId", q."courseId", a."quizId", max(a."scorePercent") AS best
        FROM "QuizAttempt" a JOIN "Quiz" q ON q.id = a."quizId"
        WHERE a.status = 'PASSED' AND NOT a.preview AND a."scorePercent" IS NOT NULL
        GROUP BY 1, 2, 3
      ) b GROUP BY 1, 2
    ) s
    WHERE e."userId" = s."userId" AND e."courseId" = s."courseId"
      AND e.status = 'COMPLETED' AND e."scorePercent" IS NULL`;
  await tx.$executeRaw`
    UPDATE "Enrollment" e SET "lastScorePercent" = s."scorePercent"
    FROM (
      SELECT DISTINCT ON (a."userId", q."courseId") a."userId", q."courseId", a."scorePercent"
      FROM "QuizAttempt" a JOIN "Quiz" q ON q.id = a."quizId"
      WHERE a.status IN ('PASSED', 'FAILED') AND NOT a.preview AND a."scorePercent" IS NOT NULL
      ORDER BY a."userId", q."courseId", a."submittedAt" DESC NULLS LAST
    ) s
    WHERE e."userId" = s."userId" AND e."courseId" = s."courseId" AND e."lastScorePercent" IS NULL`;
  await tx.$executeRaw`
    UPDATE "Enrollment" e SET "lastActivityAt" = s.last
    FROM (
      SELECT x."userId", x."courseId", max(x.at) AS last
      FROM (
        SELECT p."userId", l."courseId", coalesce(p."completedAt", p."lastSeenAt") AS at
        FROM "LessonProgress" p JOIN "Lesson" l ON l.id = p."lessonId"
        UNION ALL
        SELECT a."userId", q."courseId", coalesce(a."submittedAt", a."startedAt")
        FROM "QuizAttempt" a JOIN "Quiz" q ON q.id = a."quizId" WHERE NOT a.preview
      ) x GROUP BY 1, 2
    ) s
    WHERE e."userId" = s."userId" AND e."courseId" = s."courseId"
      AND e."lastActivityAt" IS NULL AND s.last IS NOT NULL`;
  return dated;
}

/** El avance ahora cuenta también los exámenes. A quien ya terminó no se le mueve nada. */
function progressWithExams(tx: Db): Promise<number> {
  return tx.$executeRaw`
    UPDATE "Enrollment" e SET "progressPercent" = round(100.0 * least(s.done, s.total) / s.total, 2)
    FROM (
      SELECT o.id,
        (SELECT count(*) FROM "Lesson" l WHERE l."courseId" = o."courseId")
        + (SELECT count(*) FROM "Quiz" q WHERE q."courseId" = o."courseId" AND q.status = 'PUBLISHED') AS total,
        (SELECT count(*) FROM "LessonProgress" p JOIN "Lesson" l ON l.id = p."lessonId"
          WHERE l."courseId" = o."courseId" AND p."userId" = o."userId" AND p."completedAt" IS NOT NULL)
        + (SELECT count(DISTINCT a."quizId") FROM "QuizAttempt" a JOIN "Quiz" q ON q.id = a."quizId"
          WHERE q."courseId" = o."courseId" AND q.status = 'PUBLISHED' AND a."userId" = o."userId"
            AND a.status = 'PASSED' AND NOT a.preview AND a.cycle = o.cycle) AS done
      FROM "Enrollment" o WHERE o.status <> 'COMPLETED'
    ) s
    WHERE s.id = e.id AND s.total > 0`;
}

/** Congela lo que dicen hoy las constancias de antes, que cambiaban si alguien editaba su nombre o el curso. */
async function certificateSnapshots(tx: Db): Promise<number> {
  const rows = await tx.certificate.findMany({
    where: { snapshot: { equals: Prisma.DbNull }, seal: null },
    select: { id: true, userId: true, courseId: true, folio: true, verificationCode: true, issuedAt: true, validUntil: true }
  });
  for (const row of rows) {
    const snapshot = { ...(await buildSnapshot(tx, row)), signatories: [], legacy: true as const };
    await tx.certificate.update({
      where: { id: row.id },
      data: { snapshot, scorePercent: snapshot.scorePercent, seal: certificateSeal({ ...row, snapshot }) }
    });
  }
  return rows.length;
}

/** Lo que seguía abierto en un curso archivado queda en pausa, igual que cuando se archiva uno hoy. */
function archivedCourses(tx: Db): Promise<number> {
  return tx.$executeRaw`
    UPDATE "Enrollment" e SET status = 'SUSPENDED', "pauseReason" = 'COURSE_ARCHIVED'
    FROM "Course" c WHERE c.id = e."courseId" AND c.status = 'ARCHIVED' AND e.status IN ('ACTIVE', 'EXPIRED')`;
}
