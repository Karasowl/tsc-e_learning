/**
 * El contrato dice qué rutas hay y quién puede usarlas. Aquí se comprueba contra la API
 * de verdad: que existan todas, que no haya otras, y que ninguna conteste a quien no debe.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { Permission } from "@prisma/client";
import { readConfig } from "../lib/config.js";
import { ALL_PERMISSIONS } from "../lib/permissions.js";
import { buildServer } from "../server.js";
import { startApp, type TestUser } from "../test/harness.js";

type Access = "PUBLIC" | "SESSION" | "STAFF" | "ADMIN" | "SUPERADMIN" | Permission[];
type Route = { method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; url: string; access: Access };

/** Lee renglones como: // POST /people PersonInput [PEOPLE_MANAGE] → 201 PersonCreated */
async function contractRoutes(): Promise<Route[]> {
  const text = await readFile(new URL("../contract.ts", import.meta.url), "utf8");
  return text.split("\n").flatMap((line): Route[] => {
    const match = /^\/\/ (GET|POST|PUT|PATCH|DELETE) +(\/[^\s?]*)(.*)$/.exec(line);
    if (!match) {
      return [];
    }
    const access = match[3]!.split("→")[0]!;
    const named = ALL_PERMISSIONS.filter((permission) => access.includes(permission));
    return [
      {
        method: match[1] as Route["method"],
        url: match[2]!,
        access: access.includes("público")
          ? "PUBLIC"
          : access.includes("superadministrador")
            ? "SUPERADMIN"
            : named.length > 0
              ? // "[A; ACCIÓN con B]" pide A, o B para esa acción.
                named
              : access.includes("administración")
                ? "ADMIN"
                : access.includes("[personal]")
                  ? "STAFF"
                  : "SESSION"
      }
    ];
  });
}

const key = (route: { method: string; url: string }) => `${route.method} ${route.url}`;

test("la API tiene las rutas del contrato, ni una más ni una menos", async (context) => {
  const registered = new Set<string>();
  const server = await buildServer(
    readConfig({ NODE_ENV: "test", DATABASE_URL: "postgresql://local/prueba", JWT_SECRET: "secreto-solo-para-pruebas-automaticas" }),
    ({ method, url }) => [method].flat().forEach((name) => registered.add(`${name} ${url}`))
  );
  context.after(() => server.close());
  const documented = new Set((await contractRoutes()).map(key));
  const missing = [...documented].filter((route) => !registered.has(route));
  const extra = [...registered].filter(
    (route) => !documented.has(route) && !/^(HEAD|OPTIONS) |^GET \/health/.test(route)
  );
  assert.deepEqual({ missing, extra }, { missing: [], extra: [] });
});

const app = await startApp();
if (app) {
  const routes = await contractRoutes();
  const call = (route: Route, user: TestUser | null) =>
    app.server.inject({
      method: route.method,
      url: route.url.replace(/:\w+/g, "no-existe"),
      headers: user ? { authorization: `Bearer ${user.token}` } : {},
      ...(route.method === "GET" || route.method === "DELETE" ? {} : { payload: {} })
    });

  /** Rutas que no contestaron con lo esperado. */
  const wrong = async (wanted: Route[], user: TestUser | null, expected: 401 | 403) => {
    const result: string[] = [];
    for (const route of wanted) {
      const { statusCode } = await call(route, user);
      if (statusCode !== expected) {
        result.push(`${key(route)} respondió ${statusCode}`);
      }
    }
    return result;
  };

  test("sin sesión no contesta nada que no sea público", async () => {
    const closed = routes.filter((route) => route.access !== "PUBLIC");
    assert.ok(closed.length > 100);
    assert.deepEqual(await wrong(closed, null, 401), []);
  });

  test("un colaborador no entra a lo del personal, aunque escriba la dirección", async () => {
    const guard = await app.user();
    const staffOnly = routes.filter((route) => !["PUBLIC", "SESSION"].includes(route.access as string));
    assert.deepEqual(await wrong(staffOnly, guard, 403), []);
  });

  test("al personal sin permisos no le sirve su rol", async () => {
    const limited = [
      await app.user({ roles: ["TEACHER"], permissions: [] }),
      await app.user({ roles: ["ADMIN"], permissions: [] })
    ];
    const byPermission = routes.filter((route) => Array.isArray(route.access));
    for (const user of limited) {
      assert.deepEqual(await wrong(byPermission, user, 403), []);
    }
  });

  test("lo del superadministrador no lo abre un administrador con todos los permisos", async () => {
    const admin = await app.user({ roles: ["ADMIN"], permissions: ALL_PERMISSIONS });
    const top = routes.filter((route) => route.access === "SUPERADMIN");
    assert.ok(top.length > 0);
    assert.deepEqual(await wrong(top, admin, 403), []);
  });

  test("el superadministrador entra a todo", async () => {
    const locked: string[] = [];
    for (const route of routes) {
      // Uno nuevo cada vez: cerrar las demás sesiones deja sin valor la que se usó.
      const boss = await app.user({ roles: ["SUPERADMIN"] });
      const { statusCode } = await call(route, boss);
      if (statusCode === 401 || statusCode === 403 || statusCode >= 500) {
        locked.push(`${key(route)} respondió ${statusCode}`);
      }
    }
    assert.deepEqual(locked, []);
  });
}
