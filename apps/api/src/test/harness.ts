/**
 * Pruebas de la API contra una base real y desechable.
 *
 * Cada archivo de pruebas usa su propia base, copiada de una plantilla que ya tiene
 * las tablas, así que pueden correr en paralelo sin estorbarse. Se conecta al mismo
 * servidor que DATABASE_URL, solo si está en esta máquina. Sin base a la mano, las
 * pruebas que la necesitan se saltan y lo dicen.
 *
 *   const app = await startApp();
 *   if (app) {
 *     test("...", async () => {
 *       const admin = await app.user({ roles: ["ADMIN"] });
 *       const response = await app.as(admin).post("/people", { name: "Ana" });
 *       assert.equal(response.status, 201);
 *     });
 *   }
 */
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { Permission, Prisma, PrismaClient, QuestionType, Role } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { LOCAL_DATABASE, adminClient, copyDatabase, isLocal, tablesTemplate, withDatabase } from "./database.js";

export type TestUser = { id: string; displayName: string; token: string };

export type ApiResponse<T = any> = { status: number; body: T; headers: Record<string, unknown>; raw: Buffer };

export type TestApp = Awaited<ReturnType<typeof createApp>>;

/** Levanta la API con una base nueva. Devuelve null, y deja una prueba saltada, si no hay base. */
export async function startApp(): Promise<TestApp | null> {
  const source = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || LOCAL_DATABASE;
  if (!isLocal(source)) {
    test("pruebas con base de datos", { skip: "DATABASE_URL no apunta a esta máquina" }, () => {});
    return null;
  }

  const admin = adminClient(source);
  try {
    await admin.$queryRaw`SELECT 1`;
  } catch {
    test("pruebas con base de datos", { skip: "no hay una base encendida en esta máquina" }, () => {});
    await admin.$disconnect();
    return null;
  }

  const template = await tablesTemplate(admin, source);
  const name = `tsc_t_${randomBytes(6).toString("hex")}`;
  await copyDatabase(admin, name, template);
  return createApp(admin, withDatabase(source, name), name);
}

async function createApp(admin: PrismaClient, url: string, name: string) {
  process.env.DATABASE_URL = url;
  const storageRoot = await mkdtemp(path.join(tmpdir(), "tsc-archivos-"));

  // Se cargan aquí para que la conexión se abra ya con la base de esta prueba.
  const [{ getPrisma }, { readConfig }, { buildServer }, { signSession }] = await Promise.all([
    import("@tsc-capacita/db"),
    import("../lib/config.js"),
    import("../server.js"),
    import("../lib/auth.js")
  ]);
  const prisma = getPrisma();
  const config = readConfig({
    NODE_ENV: "test",
    DATABASE_URL: url,
    JWT_SECRET: "secreto-solo-para-pruebas-automaticas",
    LOCAL_STORAGE_ROOT: storageRoot,
    RATE_LIMIT_MAX: "100000",
    NOTIFICATIONS_WORKER_ENABLED: "false"
  });
  const server: FastifyInstance = await buildServer(config);
  await server.ready();

  after(async () => {
    await server.close();
    await prisma.$disconnect();
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$disconnect();
    await rm(storageRoot, { recursive: true, force: true });
  });

  let sequence = 0;
  const next = () => (sequence += 1);

  async function call(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    target: string,
    user: TestUser | null,
    body?: unknown,
    headers: Record<string, string> = {}
  ): Promise<ApiResponse> {
    const response = await server.inject({
      method,
      url: target,
      headers: { ...(user ? { authorization: `Bearer ${user.token}` } : {}), ...headers },
      ...(body === undefined ? {} : { payload: body as object })
    });
    let parsed: unknown = null;
    if (String(response.headers["content-type"] ?? "").includes("application/json") && response.body) {
      parsed = JSON.parse(response.body);
    }
    return { status: response.statusCode, body: parsed, headers: response.headers, raw: response.rawPayload };
  }

  const as = (user: TestUser | null) => ({
    get: (target: string) => call("GET", target, user),
    post: (target: string, body: unknown = {}) => call("POST", target, user, body),
    put: (target: string, body: unknown = {}) => call("PUT", target, user, body),
    patch: (target: string, body: unknown = {}) => call("PATCH", target, user, body),
    delete: (target: string) => call("DELETE", target, user),
    upload: (target: string, file: { name: string; type: string; bytes: Buffer }, fields: Record<string, string> = {}) => {
      const boundary = "----pruebas";
      const parts = Object.entries(fields).map(([key, value]) =>
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`)
      );
      const payload = Buffer.concat([
        ...parts,
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`
        ),
        file.bytes,
        Buffer.from(`\r\n--${boundary}--\r\n`)
      ]);
      return call("POST", target, user, payload, { "content-type": `multipart/form-data; boundary=${boundary}` });
    }
  });

  /** Colaborador activo, salvo que se pida otra cosa. */
  async function user(
    input: { name?: string; roles?: Role[]; permissions?: Permission[] } & Partial<Prisma.UserUncheckedCreateInput> = {}
  ): Promise<TestUser> {
    const { name: displayName, roles = ["STUDENT"], permissions, ...rest } = input;
    const n = next();
    const created = await prisma.user.create({
      data: {
        displayName: displayName ?? `Persona ${n}`,
        email: `persona${n}@pruebas.local`,
        ...rest,
        ...(permissions ? { permissions, permissionsSetAt: new Date() } : {}),
        roles: { create: roles.map((role) => ({ role })) }
      }
    });
    return { id: created.id, displayName: created.displayName, token: signSession(server, created) };
  }

  /** Curso publicado con dos clases, salvo que se pida otra cosa. */
  async function course(
    input: { lessons?: number } & Partial<Prisma.CourseUncheckedCreateInput> = {}
  ): Promise<{ id: string; title: string; lessonIds: string[]; moduleId: string }> {
    const { lessons = 2, ...rest } = input;
    const n = next();
    const created = await prisma.course.create({
      data: { title: `Curso ${n}`, slug: `curso-${n}`, status: "PUBLISHED", publishedAt: new Date(), ...rest }
    });
    const module = await prisma.courseModule.create({ data: { courseId: created.id, title: "Módulo 1", position: 1 } });
    const lessonIds: string[] = [];
    for (let index = 1; index <= lessons; index += 1) {
      const lesson = await prisma.lesson.create({
        data: {
          courseId: created.id,
          moduleId: module.id,
          title: `Clase ${index}`,
          slug: `clase-${index}`,
          position: index,
          body: `<p>Contenido de la clase ${index}</p>`
        }
      });
      lessonIds.push(lesson.id);
    }
    return { id: created.id, title: created.title, lessonIds, moduleId: module.id };
  }

  /**
   * Examen publicado de opción única. Cada pregunta trae una opción correcta y dos
   * que no: `right(id)` y `wrong(id)` arman la respuesta.
   */
  async function quiz(
    courseId: string,
    input: { questions?: number; topics?: string[]; type?: QuestionType } & Partial<Prisma.QuizUncheckedCreateInput> = {}
  ) {
    const { questions: total = 5, topics = [], type = "SINGLE_CHOICE", ...rest } = input;
    const n = next();
    const created = await prisma.quiz.create({
      data: {
        courseId,
        title: `Examen ${n}`,
        slug: `examen-${n}`,
        status: "PUBLISHED",
        passingScorePercent: 80,
        timeLimitSec: 600,
        ...rest
      }
    });
    const questions: Array<Prisma.QuestionGetPayload<{ include: { options: true } }>> = [];
    for (let index = 1; index <= total; index += 1) {
      questions.push(
        await prisma.question.create({
          data: {
            quizId: created.id,
            type,
            prompt: `Pregunta ${index}`,
            position: index,
            topic: topics.length > 0 ? topics[(index - 1) % topics.length]! : null,
            options: {
              create: [
                { label: "Correcta", value: "a", position: 1, isCorrect: true },
                { label: "Falsa uno", value: "b", position: 2 },
                { label: "Falsa dos", value: "c", position: 3 }
              ]
            }
          },
          include: { options: true }
        })
      );
    }
    const answer = (questionId: string, correct: boolean) => {
      const question = questions.find((item) => item.id === questionId)!;
      return { questionId, selectedOptionIds: [question.options.find((option) => option.isCorrect === correct)!.id] };
    };
    return {
      id: created.id,
      title: created.title,
      questionIds: questions.map((question) => question.id),
      right: (questionId: string) => answer(questionId, true),
      wrong: (questionId: string) => answer(questionId, false)
    };
  }

  /** Cliente ficticio con un servicio. */
  async function service(input: { managerIds?: string[]; courseIds?: string[]; clientName?: string; name?: string } = {}) {
    const n = next();
    const client = await prisma.client.create({ data: { name: input.clientName ?? `Cliente ${n}` } });
    const created = await prisma.service.create({
      data: {
        clientId: client.id,
        name: input.name ?? `Servicio ${n}`,
        managers: { create: (input.managerIds ?? []).map((userId) => ({ userId })) },
        courses: { create: (input.courseIds ?? []).map((courseId) => ({ courseId })) }
      }
    });
    return { id: created.id, name: created.name, clientId: client.id };
  }

  const enroll = (userId: string, courseId: string, data: Partial<Prisma.EnrollmentUncheckedCreateInput> = {}) =>
    prisma.enrollment.create({ data: { userId, courseId, ...data } });

  return { server, prisma, config, as, user, course, quiz, service, enroll };
}
