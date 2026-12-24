/**
 * Con qué entra cada quien: su correo, su número de empleado o su celular. Ninguno se
 * repite entre cuentas, y cada cuenta necesita al menos uno.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { z } from "zod";
import { can, isStaff, type AuthContext } from "./auth.js";
import { HttpError, badRequest, optionalText } from "./http.js";
import type { Db } from "./notify.js";
import { personScope } from "./scope.js";
import { normalizePhone } from "./text.js";

export type Identity = { email: string | null; phone: string | null; employeeCode: string | null };
export type IdentityField = keyof Identity;

export const IDENTITY_FIELDS = ["employeeCode", "phone", "email"] as const satisfies IdentityField[];
export const IDENTITY_LABEL: Record<IdentityField, string> = {
  email: "correo",
  phone: "celular",
  employeeCode: "número de empleado"
};

export const PHONE_HELP = "Escribe el celular con sus 10 dígitos.";

export const emailField = optionalText(160)
  .transform((value) => value?.toLowerCase() ?? value)
  .pipe(z.email().nullish());
export const employeeCodeField = optionalText(40);
export const phoneField = optionalText(40).transform((value, context) => {
  const phone = value ? normalizePhone(value) : value;
  if (value && !phone) {
    context.addIssue({ code: "custom", message: PHONE_HELP });
  }
  return phone;
});

/** Lo que se le dice a la persona que escriba para entrar: lo más fácil de recordar primero. */
export function mainIdentity(person: Identity): { label: string; value: string } | null {
  for (const field of IDENTITY_FIELDS) {
    const value = person[field];
    if (value) {
      return { label: IDENTITY_LABEL[field], value };
    }
  }
  return null;
}

const sameText = (a: string | null, b: string | null) => a !== null && b !== null && a.toLowerCase() === b.toLowerCase();

export type Holder = Identity & { id: string; displayName: string };

/** Cuentas que ya tienen alguno de esos datos, sin distinguir mayúsculas. */
export function holdersOf(client: Db, wanted: Identity[]): Promise<Holder[]> {
  const list = (field: IdentityField) => wanted.flatMap((item) => item[field]?.toLowerCase() ?? []);
  return client.$queryRaw<Holder[]>`
    SELECT id, "displayName", email, phone, "employeeCode" FROM "User"
    WHERE lower(email) = ANY(${list("email")}) OR phone = ANY(${list("phone")})
      OR lower("employeeCode") = ANY(${list("employeeCode")})
    ORDER BY "createdAt", id`;
}

export const holds = (holder: Identity, field: IdentityField, value: string | null) => sameText(holder[field], value);

/** Lo que hace falta para dejar entrar a alguien. Nunca sale de la API. */
export const accountSelect = {
  id: true,
  displayName: true,
  email: true,
  phone: true,
  employeeCode: true,
  status: true,
  tokenVersion: true,
  mustChangePassword: true,
  passwordHash: true,
  legacyPasswordHash: true
} satisfies Prisma.UserSelect;
export type Account = Prisma.UserGetPayload<{ select: typeof accountSelect }>;

export const accountById = (id: string): Promise<Account | null> =>
  getPrisma().user.findUnique({ where: { id }, select: accountSelect });

/** La cuenta de quien escribió ese correo, número de empleado o celular. */
export async function findAccount(identifier: string): Promise<Account | null> {
  const value = identifier.trim();
  const typed: Identity = { email: value, employeeCode: value, phone: normalizePhone(value) };
  const holders = await holdersOf(getPrisma(), [typed]);
  for (const field of ["email", "employeeCode", "phone"] as const) {
    const holder = holders.find((item) => holds(item, field, typed[field]));
    if (holder) {
      return accountById(holder.id);
    }
  }
  return null;
}

export function assertCanEnter(identity: Identity): void {
  if (!mainIdentity(identity)) {
    const message = "Falta con qué entrar. Escribe el número de empleado, el celular o el correo.";
    throw badRequest(message, { employeeCode: message });
  }
}

/**
 * Hasta que termine la transacción, nadie más registra un correo, un celular ni un número
 * de empleado. El celular no tiene candado propio en la base, así que se cuida aquí.
 */
export async function lockIdentities(tx: Db): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(734503)`;
}

/** De esas cuentas, las que `auth` puede ver. */
export async function visibleIds(client: Db, auth: AuthContext, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0 || !isStaff(auth) || !(can(auth, "PEOPLE_VIEW") || can(auth, "PEOPLE_MANAGE"))) {
    return new Set();
  }
  const rows = await client.user.findMany({ where: { AND: [{ id: { in: ids } }, personScope(auth)] }, select: { id: true } });
  return new Set(rows.map((row) => row.id));
}

/** "Ese celular ya es de Ana Pérez". El nombre solo se dice a quien ya la puede ver. */
export function takenMessage(field: IdentityField, holder: Holder, visible: ReadonlySet<string>): string {
  return visible.has(holder.id)
    ? `Ese ${IDENTITY_LABEL[field]} ya es de ${holder.displayName}.`
    : `Ese ${IDENTITY_LABEL[field]} ya está registrado en otra cuenta.`;
}

/**
 * Un número de empleado que es el celular de otra persona, o al revés: con ese número entraría solo
 * una de las dos. Regresa qué decir en cada dato.
 */
export function crossedFields(
  identity: Identity,
  find: (field: IdentityField, value: string | null) => Holder | undefined,
  { exceptId, visible }: { exceptId?: string | undefined; visible: ReadonlySet<string> }
): Record<string, string> {
  const owner = (holder: Holder) => (visible.has(holder.id) ? holder.displayName : "otra cuenta");
  const byPhone = find("phone", normalizePhone(identity.employeeCode));
  const byCode = find("employeeCode", identity.phone);
  return {
    ...(byPhone && byPhone.id !== exceptId
      ? { employeeCode: `Ese número de empleado es el celular de ${owner(byPhone)}. Escribe otro.` }
      : {}),
    ...(byCode && byCode.id !== exceptId ? { phone: `Ese celular es el número de empleado de ${owner(byCode)}. Escribe otro.` } : {})
  };
}

/** Con qué buscar en la base los datos que se cruzan. */
export const crossed = (identity: Identity): Identity => ({
  email: null,
  phone: normalizePhone(identity.employeeCode),
  employeeCode: identity.phone
});

/** Lanza un 409 si algún dato ya es de otra cuenta. Se llama después de lockIdentities. */
export async function assertIdentityFree(
  tx: Db,
  identity: Identity,
  options: { exceptId?: string; auth?: AuthContext } = {}
): Promise<void> {
  const holders = (await holdersOf(tx, [identity, crossed(identity)])).filter((holder) => holder.id !== options.exceptId);
  if (holders.length === 0) {
    return;
  }
  const visible = options.auth ? await visibleIds(tx, options.auth, holders.map((holder) => holder.id)) : new Set<string>();
  const find = (field: IdentityField, value: string | null) => holders.find((item) => holds(item, field, value));
  const fields = crossedFields(identity, find, { visible });
  for (const field of IDENTITY_FIELDS) {
    const holder = find(field, identity[field]);
    if (holder) {
      fields[field] = takenMessage(field, holder, visible);
    }
  }
  throw new HttpError(409, Object.values(fields).join(" "), { code: "DUPLICATE", fields });
}
