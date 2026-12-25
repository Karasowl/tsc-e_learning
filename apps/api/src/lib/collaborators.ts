/** Gente activa: a quién se le asigna un curso o se cita a una capacitación, y quién puede darla. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { badRequest } from "./http.js";
import type { Db } from "./notify.js";
import { listText } from "./text.js";

/** Colaboradores que no están dados de baja. Cuenta también quien aún no activa su cuenta. */
export const activeCollaborators = {
  status: { not: "DISABLED" },
  roles: { some: { role: "STUDENT" } }
} satisfies Prisma.UserWhereInput;

/** Instructores y administradores con la cuenta activa: pueden llevar un servicio o dar una capacitación. */
export const activeStaff = {
  status: "ACTIVE",
  roles: { some: { role: { in: ["TEACHER", "ADMIN", "SUPERADMIN"] } } }
} satisfies Prisma.UserWhereInput;

export type Collaborator = { id: string; displayName: string };

/**
 * Los que se pidieron, sin repetir. Si alguno ya no está activo, dice quién para que lo quiten.
 * Dentro de una transacción se le pasa `client`: con otra conexión se quedaría esperando a las
 * peticiones que la están esperando a ella.
 */
export async function findCollaborators(ids: string[], client: Db = getPrisma()): Promise<Collaborator[]> {
  const wanted = [...new Set(ids)];
  const found = await client.user.findMany({
    where: { id: { in: wanted }, ...activeCollaborators },
    orderBy: [{ displayName: "asc" }, { id: "asc" }],
    select: { id: true, displayName: true }
  });
  if (found.length === wanted.length) {
    return found;
  }
  const active = new Set(found.map((person) => person.id));
  const missing = await client.user.findMany({
    where: { id: { in: wanted.filter((id) => !active.has(id)) } },
    orderBy: { displayName: "asc" },
    select: { displayName: true }
  });
  const names = missing.map((person) => person.displayName);
  const message =
    names.length === 0
      ? "Una de las personas que elegiste ya no existe. Actualiza la pantalla y elige otra vez."
      : names.length === 1
        ? `${names[0]!} ya no es un colaborador activo. Quita su nombre de la lista.`
        : `${listText(names, 3)} ya no son colaboradores activos. Quita sus nombres de la lista.`;
  throw badRequest(message, { userIds: message });
}
