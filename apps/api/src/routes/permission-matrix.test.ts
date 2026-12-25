/**
 * Quién entra a cada ruta, cuenta por cuenta, según lo que el contrato pone entre corchetes. Si un
 * permiso abre algo que no es suyo, o deja de abrir lo suyo, aquí sale el renglón. Que las rutas
 * existan y que nada conteste sin sesión lo prueba contract-routes.test.ts.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { Permission, Role } from "@prisma/client";
import { ALL_PERMISSIONS, PERMISSION_PRESETS } from "../lib/permissions.js";
import { startApp, type TestUser } from "../test/harness.js";

type Route = { method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; url: string; access: string };
type Account = { roles: Role[]; permissions: Permission[] };

/** Un instructor no los puede tener, aunque alguien los guarde en su lista. */
const ONLY_ADMIN: Permission[] = ["INSTRUCTORS_MANAGE", "CLIENTS_MANAGE", "CERTIFICATES_DESIGN", "AUDIT_VIEW"];

/** Los permisos que nombra la ruta. "[A | B]" y "[A; ACCIÓN con B]" se abren con cualquiera. "[A + B]" pide los dos. */
const named = (route: Route) => ALL_PERMISSIONS.filter((permission) => route.access.includes(permission));

function allows(route: Route, { roles, permissions }: Account): boolean {
  const isAdmin = roles.includes("ADMIN");
  if (roles.includes("SUPERADMIN") || route.access.includes("público")) {
    return true;
  }
  if (route.access.includes("superadministrador") || (route.access.includes("administración") && !isAdmin)) {
    return false;
  }
  const asked = named(route);
  if (asked.length > 0) {
    const has = (permission: Permission) => permissions.includes(permission) && (isAdmin || !ONLY_ADMIN.includes(permission));
    return /[A-Z_]+ \+ [A-Z_]+/.test(route.access) ? asked.every(has) : asked.some(has);
  }
  return isAdmin || roles.includes("TEACHER") || !route.access.includes("[personal]");
}

/** Lee renglones como: // POST /people PersonInput [PEOPLE_MANAGE] → 201 PersonCreated */
async function contractRoutes(): Promise<Route[]> {
  const text = await readFile(new URL("../contract.ts", import.meta.url), "utf8");
  // Lo que no cupo sigue en el renglón de abajo.
  const lines = text.replace(/\n\/\/ {4,}/g, " ").matchAll(/^\/\/ (GET|POST|PUT|PATCH|DELETE) +(\/[^\s?]*)(.*)$/gm);
  return [...lines].map(([, method, url, rest]) => ({ method, url, access: rest!.split("→")[0]! }) as Route);
}

const app = await startApp();
if (app) {
  const { prisma } = app;
  // Cerrar las demás sesiones deja sin valor la que se está usando para probar.
  const routes = (await contractRoutes()).filter((route) => route.url !== "/me/logout-others");

  /** Llama esas rutas con esa cuenta. Regresa las que no contestaron como dice el contrato. */
  async function surprises(account: Account, wanted = routes): Promise<string[]> {
    const user = await app!.user(account);
    const answers = await Promise.all(
      wanted.map(async (route) => {
        const { statusCode } = await app!.server.inject({
          method: route.method,
          url: route.url.replace(/:\w+/g, "no-existe"),
          headers: { authorization: `Bearer ${user.token}` },
          ...(route.method === "GET" || route.method === "DELETE" ? {} : { payload: {} })
        });
        const right = allows(route, account) ? ![401, 403].includes(statusCode) && statusCode < 500 : statusCode === 403;
        return right ? [] : [`${route.method} ${route.url} respondió ${statusCode}`];
      })
    );
    return answers.flat();
  }

  const accounts: Record<string, Account> = {
    "un colaborador": { roles: ["STUDENT"], permissions: [] },
    "un instructor sin permisos": { roles: ["TEACHER"], permissions: [] },
    "un supervisor": { roles: ["TEACHER"], permissions: PERMISSION_PRESETS.find((preset) => preset.key === "supervisor")!.permissions },
    "un instructor con toda la lista": { roles: ["TEACHER"], permissions: ALL_PERMISSIONS },
    "un administrador sin permisos": { roles: ["ADMIN"], permissions: [] },
    "un administrador con todo": { roles: ["ADMIN"], permissions: ALL_PERMISSIONS },
    "el superadministrador": { roles: ["SUPERADMIN"], permissions: [] }
  };
  for (const [name, account] of Object.entries(accounts)) {
    test(`${name} entra solo a lo que le toca`, async () => {
      assert.ok(routes.length > 150, "no se leyó el contrato");
      assert.deepEqual(await surprises(account), []);
    });
  }

  for (const role of ["TEACHER", "ADMIN"] as const) {
    test(`cada permiso abre solo lo suyo, con el rol ${role}`, async () => {
      const byPermission = routes.filter((route) => named(route).length > 0);
      const found: string[] = [];
      for (const permission of ALL_PERMISSIONS) {
        const wrong = await surprises({ roles: [role], permissions: [permission] }, byPermission);
        found.push(...wrong.map((line) => `con ${permission}, ${line}`));
      }
      assert.deepEqual(found, []);
    });
  }

  test("con el identificador de algo de otro instructor, responde que no existe", async () => {
    /** Su curso, su servicio, su gente y lo que ha pasado con ella. */
    const world = async (teacher: TestUser) => {
      const course = await app.course({ teacherId: teacher.id, status: "DRAFT" });
      const quiz = await app.quiz(course.id);
      const service = await app.service({ managerIds: [teacher.id] });
      const guard = await app.user();
      await prisma.serviceAssignment.create({ data: { userId: guard.id, serviceId: service.id } });
      const enrollment = await app.enroll(guard.id, course.id);
      const exam = { userId: guard.id, quizId: quiz.id };
      const attempt = await prisma.quizAttempt.create({ data: { ...exam, status: "FAILED", submittedAt: new Date() } });
      const reinforcement = await prisma.reinforcement.create({ data: { ...exam, courseId: course.id, attemptId: attempt.id, topics: [] } });
      const session = await prisma.trainingSession.create({ data: { title: "Práctica", startsAt: new Date(), instructorId: teacher.id } });
      return {
        ids: [guard, course, quiz, service, enrollment, attempt, reinforcement, session].map((item) => item.id),
        paths: [
          `/people/${guard.id}`,
          `/services/${service.id}`,
          `/services/${service.id}/coverage`,
          `/admin/courses/${course.id}`,
          `/admin/lessons/${course.lessonIds[0]}`,
          `/admin/quizzes/${quiz.id}`,
          `/admin/quizzes/${quiz.id}/stats`,
          `/admin/attempts/${attempt.id}`,
          `/reinforcements/${reinforcement.id}`,
          `/sessions/${session.id}`
        ]
      };
    };
    // Con todos sus permisos, menos ver los cursos de los demás.
    const me = await app.user({ roles: ["TEACHER"], permissions: ALL_PERMISSIONS.filter((permission) => permission !== "COURSES_ALL") });
    const [mine, foreign] = [await world(me), await world(await app.user({ roles: ["TEACHER"] }))];
    const open = (paths: string[]) => Promise.all(paths.map(async (path) => `${(await app.as(me).get(path)).status} ${path}`));
    assert.deepEqual(await open(mine.paths), mine.paths.map((path) => `200 ${path}`));
    assert.deepEqual(await open(foreign.paths), foreign.paths.map((path) => `404 ${path}`));

    for (const list of ["/people", "/services", "/admin/courses", "/assignments", "/reports/training", "/reinforcements", "/sessions"]) {
      const answer: string = (await app.as(me).get(list)).raw.toString();
      const shown = (ids: string[]) => ids.filter((id) => answer.includes(id)).length;
      assert.ok(shown(mine.ids) > 0, `${list} no trae lo propio`);
      assert.equal(shown(foreign.ids), 0, `${list} trae algo de otro instructor`);
    }
  });
}
