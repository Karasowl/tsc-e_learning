/**
 * Búsqueda que no distingue acentos ni mayúsculas, y acepta las palabras en cualquier
 * orden: "perez ana" encuentra a "Ana Pérez López".
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";

export function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function terms(search: string): string[] {
  return normalizeText(search).split(" ").filter(Boolean).slice(0, 6);
}

/** Para listas cortas que ya están en memoria (cursos, clientes, servicios). */
export function matchesSearch(search: string | undefined, ...fields: Array<string | null | undefined>): boolean {
  if (!search) {
    return true;
  }
  const text = normalizeText(fields.filter(Boolean).join(" "));
  return terms(search).every((term) => text.includes(term));
}

/** Filtro de personas por nombre, número de empleado, correo o celular. */
export async function peopleMatching(search: string | undefined): Promise<Prisma.UserWhereInput> {
  const words = search ? terms(search) : [];
  if (words.length === 0) {
    return {};
  }
  const patterns = words.map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`);
  const rows = await getPrisma().$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "User"
    WHERE translate(
      lower(concat_ws(' ', "displayName", "employeeCode", email, phone)),
      'áéíóúüñàèìòù', 'aeiouunaeiou'
    ) LIKE ALL (${patterns})
    LIMIT 5000`;
  return { id: { in: rows.map((row) => row.id) } };
}
