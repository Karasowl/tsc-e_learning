/** Instructores y administradores, y lo que puede hacer cada quien. Contrato, sección 3. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AccessClosed, Ok, PermissionCatalog, StaffRow } from "../contract.js";
import { closeSessions, setPermissions } from "../lib/account-changes.js";
import { logAdminAction } from "../lib/audit.js";
import { authorize, authorizeStaff, authorizeSuperAdmin, isSuperAdmin, type AuthContext } from "../lib/auth.js";
import { conflict, forbidden, idParams, notFound, parse } from "../lib/http.js";
import { rolesOf, whyNotManage } from "../lib/people.js";
import {
  PERMISSION_CATALOG,
  PERMISSION_PRESETS,
  canManageAccount,
  effectivePermissions,
  grantablePermissions
} from "../lib/permissions.js";
import { instructorRatings } from "../lib/survey-results.js";
import { listText } from "../lib/text.js";
import { isoOrNull, personRef, personSelect } from "../lib/views.js";

const permission = z.enum(PERMISSION_CATALOG.map((item) => item.key));

const staffSelect = {
  ...personSelect,
  email: true,
  phone: true,
  status: true,
  lastLoginAt: true,
  permissions: true,
  permissionsSetAt: true,
  roles: { select: { role: true } },
  _count: {
    select: {
      authoredCourses: { where: { status: { not: "ARCHIVED" } } },
      managedServices: { where: { service: { status: "ACTIVE" } } }
    }
  }
} satisfies Prisma.UserSelect;

const administrators = { some: { role: { in: ["ADMIN", "SUPERADMIN"] } } } satisfies Prisma.UserRoleListRelationFilter;
const instructors = { some: { role: "TEACHER" } } satisfies Prisma.UserRoleListRelationFilter;

/** Personal que puede ver. A los administradores solo los ve el superadministrador. */
function staffScope(auth: AuthContext): Prisma.UserWhereInput {
  return isSuperAdmin(auth)
    ? { OR: [{ roles: administrators }, { roles: instructors }] }
    : { AND: [{ roles: instructors }, { NOT: { roles: administrators } }] };
}

async function staffRows(auth: AuthContext, where: Prisma.UserWhereInput): Promise<StaffRow[]> {
  const people = await getPrisma().user.findMany({
    where: { AND: [staffScope(auth), where] },
    orderBy: [{ displayName: "asc" }, { id: "asc" }],
    select: staffSelect
  });
  const ratings = await instructorRatings(people.map((person) => person.id));
  return people.map((person) => {
    const roles = rolesOf(person);
    const editable = canManageAccount(auth, { id: person.id, roles }) && !roles.includes("SUPERADMIN");
    return {
      ...personRef(person),
      email: person.email,
      phone: person.phone,
      status: person.status,
      roles,
      permissions: effectivePermissions({ ...person, roles }),
      customized: person.permissionsSetAt !== null,
      grantable: editable ? grantablePermissions(auth, roles) : [],
      manageable: whyNotManage(auth, { ...person, roles }) === null,
      lastLoginAt: isoOrNull(person.lastLoginAt),
      courses: person._count.authoredCourses,
      services: person._count.managedServices,
      survey: ratings.get(person.id) ?? null
    };
  });
}

async function staffRow(auth: AuthContext, id: string): Promise<StaffRow> {
  const [row] = await staffRows(auth, { id });
  if (!row) {
    throw notFound("No encontramos a esa persona entre el personal.");
  }
  return row;
}

export async function registerStaffRoutes(server: FastifyInstance) {
  server.get("/permissions", async (request): Promise<PermissionCatalog> => {
    await authorizeStaff(request);
    return { items: PERMISSION_CATALOG, presets: PERMISSION_PRESETS, max: 15 };
  });

  server.get("/staff", async (request): Promise<StaffRow[]> => {
    const auth = await authorize(request, "INSTRUCTORS_MANAGE");
    const { role } = parse(z.object({ role: z.enum(["ADMIN", "TEACHER"]).optional() }), request.query);
    if (role === "ADMIN" && !isSuperAdmin(auth)) {
      throw forbidden("Solo el superadministrador ve a los administradores.");
    }
    return staffRows(auth, role === "ADMIN" ? { roles: administrators } : role === "TEACHER" ? { roles: instructors } : {});
  });

  server.get("/staff/:id", async (request): Promise<StaffRow> => {
    const auth = await authorize(request, "INSTRUCTORS_MANAGE");
    return staffRow(auth, parse(idParams, request.params).id);
  });

  server.put("/staff/:id/permissions", async (request): Promise<StaffRow & AccessClosed> => {
    const auth = await authorize(request, "INSTRUCTORS_MANAGE");
    const person = await staffRow(auth, parse(idParams, request.params).id);
    if (person.id === auth.userId) {
      throw forbidden("Nadie cambia sus propios permisos.");
    }
    if (person.roles.includes("SUPERADMIN")) {
      throw conflict("El superadministrador puede hacer todo, y eso no se ajusta.", "SUPERADMIN");
    }
    const { permissions } = parse(z.object({ permissions: z.array(permission).max(30).nullable() }), request.body);
    const { before, after, needsLink } = await setPermissions(person.id, permissions, { auth, now: new Date() });
    const labels = (keep: (key: (typeof before)[number]) => boolean) =>
      PERMISSION_CATALOG.filter((item) => keep(item.key)).map((item) => item.label);
    const given = labels((key) => after.includes(key) && !before.includes(key));
    const taken = labels((key) => before.includes(key) && !after.includes(key));
    if (given.length > 0 || taken.length > 0) {
      const parts = [
        ...(given.length > 0 ? [`Le dio: ${listText(given)}.`] : []),
        ...(taken.length > 0 ? [`Le quitó: ${listText(taken)}.`] : [])
      ];
      await logAdminAction({
        actorId: auth.userId,
        action: "USER_PERMISSIONS_CHANGED",
        summary: `Cambió lo que puede hacer ${person.name}. ${parts.join(" ")}`,
        targetType: "USER",
        targetId: person.id,
        logger: request.log
      });
    }
    return { ...(await staffRow(auth, person.id)), needsLink };
  });

  server.post("/staff/:id/close-sessions", async (request): Promise<Ok> => {
    const auth = await authorizeSuperAdmin(request);
    const person = await staffRow(auth, parse(idParams, request.params).id);
    if (person.id === auth.userId) {
      throw forbidden("Para cerrar tus otras sesiones usa la opción de tu perfil.");
    }
    await closeSessions(person.id);
    await logAdminAction({
      actorId: auth.userId,
      action: "USER_SESSIONS_CLOSED",
      summary: `Cerró la sesión de ${person.name} en todos sus equipos.`,
      targetType: "USER",
      targetId: person.id,
      logger: request.log
    });
    return { ok: true };
  });
}
