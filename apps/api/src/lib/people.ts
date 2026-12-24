/** Cuentas de las personas: cómo se listan, qué roles tienen y quién las puede cambiar. */
import type { Permission, Prisma, Role } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { z } from "zod";
import type { PersonRow } from "../contract.js";
import { can, isSuperAdmin, type AuthContext } from "./auth.js";
import { countBy, countsOf, expectedWhere, overdueWhere, toCompliance } from "./compliance.js";
import { forbidden, notFound } from "./http.js";
import {
  canManageAccount,
  defaultPermissions,
  effectivePermissions,
  grantablePermissions,
  grantableRoles,
  type PermissionHolder
} from "./permissions.js";
import { managedPersonScope, personScope } from "./scope.js";
import { getSettings } from "./settings.js";
import { accreditedWhere, trainingStatusWhere } from "./training-status.js";
import { listText } from "./text.js";
import { activeServicesSelect, currentService, isoOrNull, personRef, personSelect } from "./views.js";

/** Del que más alcance tiene al que menos. */
const ROLES: Role[] = ["SUPERADMIN", "ADMIN", "TEACHER", "STUDENT"];
const ROLE_LABEL: Record<Role, string> = {
  SUPERADMIN: "Superadministración",
  ADMIN: "Administración",
  TEACHER: "Instructor",
  STUDENT: "Colaborador"
};
/** "el rol de Instructor", "los roles de Instructor y Colaborador". */
export const rolesText = (roles: Role[]): string =>
  `${roles.length === 1 ? "el rol" : "los roles"} de ${listText(roles.map((role) => ROLE_LABEL[role]))}`;
export const roleSchema = z.enum(["SUPERADMIN", "ADMIN", "TEACHER", "STUDENT"]);
export const sortRoles = (roles: Role[]): Role[] => ROLES.filter((role) => roles.includes(role));
export const rolesOf = (person: { roles: Array<{ role: Role }> }): Role[] => sortRoles(person.roles.map((entry) => entry.role));

/** Nombre completo como sale en las constancias. */
export const nameField = z
  .string()
  .trim()
  .min(2, "Escribe el nombre completo.")
  .max(120)
  .regex(/\p{L}.*\p{L}/u, "Escribe el nombre con letras.")
  .transform((value) => value.replace(/\s+/g, " "));

// ---------------------------------------------------------------------------
// Listas
// ---------------------------------------------------------------------------

export const personRowSelect = {
  ...personSelect,
  ...activeServicesSelect,
  email: true,
  phone: true,
  employeeCode: true,
  status: true,
  lastLoginAt: true,
  roles: { select: { role: true } }
} satisfies Prisma.UserSelect;
type PersonRowData = Prisma.UserGetPayload<{ select: typeof personRowSelect }>;

/** Convierte una página de personas. El avance de todas se cuenta de una vez. */
export async function personRows(people: PersonRowData[], now: Date): Promise<PersonRow[]> {
  const [{ light }, counts] = await Promise.all([
    getSettings(),
    countBy("userId", { userId: { in: people.map((person) => person.id) } }, now)
  ]);
  return people.map((person) => {
    const { overdue, reinforcement, ...compliance } = countsOf(counts, person.id);
    return {
      ...personRef(person),
      email: person.email,
      phone: person.phone,
      employeeCode: person.employeeCode,
      status: person.status,
      roles: rolesOf(person),
      service: currentService(person),
      training: { ...toCompliance(compliance, light), overdue, reinforcement },
      lastLoginAt: isoOrNull(person.lastLoginAt)
    };
  });
}

export const TRAINING_FILTERS = ["OVERDUE", "REINFORCEMENT", "READY", "NONE"] as const;

/** Personas según cómo van. Cuenta lo mismo que PersonRow.training: ver compliance.ts. */
export function trainingFilter(filter: (typeof TRAINING_FILTERS)[number], now: Date): Prisma.UserWhereInput {
  const counted: Prisma.EnrollmentWhereInput = { AND: [{ status: { not: "SUSPENDED" } }, expectedWhere(now)] };
  const enrollments = {
    OVERDUE: { some: overdueWhere(now) },
    REINFORCEMENT: { some: trainingStatusWhere("REINFORCEMENT", now) },
    READY: { some: counted, none: { AND: [counted, { NOT: accreditedWhere(now) }] } },
    NONE: { none: counted }
  } satisfies Record<typeof filter, Prisma.EnrollmentListRelationFilter>;
  return { status: { not: "DISABLED" }, enrollments: enrollments[filter] };
}

// ---------------------------------------------------------------------------
// Quién puede cambiar a quién
// ---------------------------------------------------------------------------

const targetSelect = {
  id: true,
  displayName: true,
  email: true,
  phone: true,
  employeeCode: true,
  status: true,
  photoAssetId: true,
  permissions: true,
  permissionsSetAt: true,
  roles: { select: { role: true } }
} satisfies Prisma.UserSelect;

/** La persona, si quien pide la puede ver. */
export async function visiblePerson(auth: AuthContext, id: string) {
  const person = await getPrisma().user.findFirst({ where: { AND: [{ id }, personScope(auth)] }, select: targetSelect });
  if (!person) {
    throw notFound("No encontramos a esa persona.");
  }
  return { ...person, roles: rolesOf(person) };
}

const administers = (person: { roles: Role[] }) => person.roles.some((role) => role === "ADMIN" || role === "SUPERADMIN");

/** Por qué no puede cambiar esa cuenta. Null si sí puede. `own` es lo que se le dice si es la suya. */
export function whyNotManage(
  auth: AuthContext,
  person: { id: string } & PermissionHolder,
  own = "Tu propia cuenta se cambia desde tu perfil."
): string | null {
  if (canManageAccount(auth, person)) {
    // Con su correo o una contraseña temporal se entra como esa persona.
    return effectivePermissions(person).every((permission) => can(auth, permission))
      ? null
      : "Esta persona tiene permisos que tú no tienes. Su cuenta la cambia el superadministrador.";
  }
  if (person.id === auth.userId) {
    return own;
  }
  return administers(person)
    ? "Solo el superadministrador puede cambiar la cuenta de un administrador."
    : "Tu cuenta no tiene permiso para administrar instructores.";
}

export const NOT_YOURS = "Solo puedes cambiar la cuenta de quien diste de alta o trabaja nada más en tus servicios.";

/** Es de su gente, además de poder verla. */
export async function isManaged(auth: AuthContext, id: string): Promise<boolean> {
  return (await getPrisma().user.count({ where: { AND: [{ id }, managedPersonScope(auth)] } })) > 0;
}

/** La persona, si quien pide además puede cambiar su cuenta. */
export async function manageablePerson(auth: AuthContext, id: string, own?: string) {
  const person = await visiblePerson(auth, id);
  const reason = whyNotManage(auth, person, own) ?? ((await isManaged(auth, id)) ? null : NOT_YOURS);
  if (reason) {
    throw forbidden(reason);
  }
  return person;
}

/** Roles que quien pide le puede dar o quitar a esa persona. Nadie se cambia los suyos. */
export function changeableRoles(auth: AuthContext, person: { id: string; roles: Role[] }): Role[] {
  const allowed = can(auth, "INSTRUCTORS_MANAGE") && person.id !== auth.userId && (isSuperAdmin(auth) || !administers(person));
  return allowed ? grantableRoles(auth) : [];
}

const ROLE_DENIED: Record<Role, string> = {
  SUPERADMIN: "Solo el superadministrador nombra o retira administradores.",
  ADMIN: "Solo el superadministrador nombra o retira administradores.",
  TEACHER: "Tu cuenta no tiene permiso para nombrar o retirar instructores.",
  STUDENT: "Tu cuenta no tiene permiso para administrar colaboradores."
};

/** Lanza un 403 si alguno de esos roles no está entre los que puede mover. */
export function assertRolesAllowed(roles: Role[], allowed: Role[]): void {
  const denied = roles.find((role) => !allowed.includes(role));
  if (denied) {
    throw forbidden(ROLE_DENIED[denied]);
  }
}

/**
 * Permisos con los que empieza alguien del personal: los de costumbre de su rol, menos los
 * que no tiene quien lo nombra. Nadie da lo que no tiene.
 */
export function startingPermissions(
  auth: AuthContext,
  roles: Role[]
): { permissions: Permission[]; permissionsSetAt: Date | null; permissionsSetById: string | null } {
  const usual = defaultPermissions(roles);
  const grantable = new Set(grantablePermissions(auth, roles));
  const given = usual.filter((permission) => grantable.has(permission));
  return given.length === usual.length
    ? { permissions: [], permissionsSetAt: null, permissionsSetById: null }
    : { permissions: given, permissionsSetAt: new Date(), permissionsSetById: auth.userId };
}
