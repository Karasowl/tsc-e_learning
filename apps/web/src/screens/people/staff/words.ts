/** Qué puede hacer cada quien del personal, dicho en palabras. */
import type { Permission, PermissionCatalog, PermissionInfo, PermissionPreset, Role, StaffRow } from "@/lib/contract";

/** El papel con el que se administra a alguien. Quien administra y además capacita cuenta como administrador. */
export type StaffRole = PermissionPreset["role"];

export const roleOf = ({ roles }: { roles: Role[] }): StaffRole => (roles.includes("ADMIN") || roles.includes("SUPERADMIN") ? "ADMIN" : "TEACHER");
export const isSuper = ({ roles }: { roles: Role[] }) => roles.includes("SUPERADMIN");

/** Los permisos que admite su papel. */
export const possibleFor = ({ items }: PermissionCatalog, { roles }: { roles: Role[] }): PermissionInfo[] =>
  items.filter((item) => item.roles.some((role) => roles.includes(role)));

/** Los que trae de costumbre su papel. */
export const usualFor = (items: PermissionInfo[], roles: readonly Role[]): Permission[] =>
  items.filter((item) => item.defaults.some((role) => roles.includes(role))).map((item) => item.key);

export const sameSet = (a: readonly Permission[], b: readonly Permission[]) => a.length === b.length && a.every((key) => b.includes(key));

/**
 * La plantilla que es igual a esos permisos. Quien mira y no puede dar todos compara solo los
 * que sí: para esa persona, "Instructor" es lo que puede dar de esa plantilla.
 */
export function presetOf(
  { presets }: PermissionCatalog,
  role: StaffRole,
  permissions: readonly Permission[],
  grantable?: readonly Permission[]
): PermissionPreset | undefined {
  const within = (keys: readonly Permission[]) => (grantable ? keys.filter((key) => grantable.includes(key)) : keys);
  return presets.find((preset) => preset.role === role && sameSet(within(preset.permissions), within(permissions)));
}

/** "Capital humano", o "A la medida" si no es ninguna plantilla. */
export function powersName(catalog: PermissionCatalog, person: StaffRow): string {
  return isSuper(person) ? "Todo" : (presetOf(catalog, roleOf(person), person.permissions)?.label ?? "A la medida");
}

/** "6 de 14 permisos" */
export const powersCount = (catalog: PermissionCatalog, person: StaffRow) =>
  `${person.permissions.length} de ${possibleFor(catalog, person).length || catalog.items.length} permisos`;

/** Los permisos por tema, en el orden del catálogo. */
export function byGroup(items: PermissionInfo[]): Array<{ name: string; items: PermissionInfo[] }> {
  const groups: Array<{ name: string; items: PermissionInfo[] }> = [];
  for (const item of items) {
    const group = groups.find(({ name }) => name === item.group);
    if (group) {
      group.items.push(item);
    } else {
      groups.push({ name: item.group, items: [item] });
    }
  }
  return groups;
}
