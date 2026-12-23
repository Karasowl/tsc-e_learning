import assert from "node:assert/strict";
import { test } from "node:test";
import type { Permission, Role } from "@prisma/client";
import {
  ALL_PERMISSIONS,
  PERMISSION_PRESETS,
  assignablePermissions,
  canManageAccount,
  defaultPermissions,
  effectivePermissions,
  grantablePermissions,
  grantableRoles,
  mergePermissions,
  type Actor
} from "./permissions.js";

function actor(roles: Role[], permissions: Permission[] = defaultPermissions(roles)): Actor {
  return { userId: "yo", roles, permissions: new Set(permissions) };
}

test("el catálogo no pasa de 15 permisos ni repite ninguno", () => {
  assert.ok(ALL_PERMISSIONS.length <= 15);
  assert.equal(new Set(ALL_PERMISSIONS).size, ALL_PERMISSIONS.length);
});

test("el superadministrador tiene todo aunque su lista diga otra cosa", () => {
  const holder = { roles: ["SUPERADMIN"] as Role[], permissions: [], permissionsSetAt: new Date() };
  assert.deepEqual(effectivePermissions(holder), ALL_PERMISSIONS);
});

test("sin ajuste valen los permisos de costumbre del rol", () => {
  const holder = { roles: ["TEACHER"] as Role[], permissions: [], permissionsSetAt: null };
  assert.deepEqual(effectivePermissions(holder), defaultPermissions(["TEACHER"]));
  assert.deepEqual(effectivePermissions({ ...holder, roles: ["STUDENT"] }), []);
});

test("una lista ajustada manda, incluso vacía", () => {
  const holder = { roles: ["ADMIN"] as Role[], permissions: [] as Permission[], permissionsSetAt: new Date() };
  assert.deepEqual(effectivePermissions(holder), []);
  assert.deepEqual(effectivePermissions({ ...holder, permissions: ["PEOPLE_VIEW"] }), ["PEOPLE_VIEW"]);
});

test("al bajar de administrador a instructor se caen los permisos de administración", () => {
  const holder = {
    roles: ["TEACHER"] as Role[],
    permissions: ["COURSES_CREATE", "AUDIT_VIEW", "CLIENTS_MANAGE"] as Permission[],
    permissionsSetAt: new Date()
  };
  assert.deepEqual(effectivePermissions(holder), ["COURSES_CREATE"]);
});

test("un administrador no toca a otro administrador ni al superadministrador", () => {
  const admin = actor(["ADMIN"]);
  assert.equal(canManageAccount(admin, { id: "a", roles: ["ADMIN"] }), false);
  assert.equal(canManageAccount(admin, { id: "s", roles: ["SUPERADMIN"] }), false);
  assert.equal(canManageAccount(admin, { id: "i", roles: ["TEACHER"] }), true);
  assert.equal(canManageAccount(admin, { id: "g", roles: ["STUDENT"] }), true);
  assert.equal(canManageAccount(admin, { id: "yo", roles: ["STUDENT"] }), false);
});

test("sin el permiso de instructores, un administrador no los administra", () => {
  const admin = actor(["ADMIN"], ["PEOPLE_MANAGE"]);
  assert.equal(canManageAccount(admin, { id: "i", roles: ["TEACHER", "STUDENT"] }), false);
  assert.deepEqual(grantableRoles(admin), ["STUDENT"]);
});

test("un instructor nunca administra a otro instructor", () => {
  const teacher = actor(["TEACHER"], ["PEOPLE_MANAGE"]);
  assert.equal(canManageAccount(teacher, { id: "i", roles: ["TEACHER"] }), false);
  assert.equal(canManageAccount(teacher, { id: "g", roles: ["STUDENT"] }), true);
  assert.deepEqual(grantableRoles(teacher), ["STUDENT"]);
});

test("nadie da un permiso que no tiene", () => {
  const admin = actor(["ADMIN"], ["INSTRUCTORS_MANAGE", "COURSES_CREATE"]);
  assert.deepEqual(grantablePermissions(admin, ["TEACHER"]), ["COURSES_CREATE"]);
  assert.deepEqual(grantablePermissions(actor(["SUPERADMIN"]), ["TEACHER"]), assignablePermissions(["TEACHER"]));
});

test("lo que no se puede dar se queda como estaba", () => {
  const merged = mergePermissions({
    requested: ["COURSES_CREATE", "PEOPLE_MANAGE"],
    current: ["CLIENT_REPORTS", "COURSES_PUBLISH"],
    grantable: ["COURSES_CREATE", "COURSES_PUBLISH"]
  });
  // Agrega COURSES_CREATE, quita COURSES_PUBLISH, conserva CLIENT_REPORTS e ignora PEOPLE_MANAGE.
  assert.deepEqual(merged, ["COURSES_CREATE", "CLIENT_REPORTS"]);
});

test("los perfiles sugeridos solo traen permisos que su rol admite", () => {
  for (const preset of PERMISSION_PRESETS) {
    const allowed = new Set(assignablePermissions([preset.role]));
    for (const key of preset.permissions) {
      assert.ok(allowed.has(key), `${preset.key} trae ${key}, que ${preset.role} no admite`);
    }
  }
});
