"use client";

/**
 * Dar o quitar un papel: instructor, administrador o superadministrador. Siempre pregunta
 * antes, con el nombre de la persona y con lo que cambia para ella.
 *
 *   const roles = useRoleChange();
 *   <Button onClick={() => void roles.give(person, "TEACHER")}>Nombrar instructor</Button>
 */
import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { api } from "@/lib/api";
import type { Ok, Permission, PermissionCatalog, PersonRef, Role } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { firstName } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { confirmAction, Stack, type Question } from "@/ui";
import styles from "./staff.module.css";

type Who = Pick<PersonRef, "id" | "name"> & { roles: Role[] };
type StaffRole = Exclude<Role, "STUDENT">;

/** Todo lo que cambia cuando alguien gana o pierde un papel. */
export const refreshStaff = () => refresh("/people", "/staff", "/dashboard", "/surveys");

export const saveRoles = (person: Who, roles: Role[]) => api.put<Ok>(`/people/${person.id}/roles`, { roles });

export function useRoleChange() {
  const me = useMe();
  const save = useAction(saveRoles, { onDone: refreshStaff });
  const usual = useAction(async (role: Role) => {
    const { items } = await api.get<PermissionCatalog>("/permissions");
    // Nadie da lo que no tiene.
    return items.filter((item) => item.defaults.includes(role) && can(me, item.key));
  });

  /** Falso si se arrepintió o no se pudo. */
  const give = async (person: Who, role: StaffRole): Promise<boolean> => {
    const powers = role === "SUPERADMIN" ? [] : await usual.run(role);
    const sure = powers && (await confirmAction(GIVE[role](person, <PowerList items={powers} />)));
    return sure ? (await save.run(person, [...new Set([...person.roles, role])])) !== undefined : false;
  };
  const take = async (person: Who, role: StaffRole): Promise<boolean> => {
    const rest = person.roles.filter((own) => own !== role);
    // Quien deja la superadministración sigue administrando, y quien deja de capacitar sigue tomando sus cursos.
    const next: Role[] = role === "SUPERADMIN" ? [...new Set<Role>(["ADMIN", ...rest])] : rest.length > 0 ? rest : ["STUDENT"];
    const sure = await confirmAction(TAKE[role](person));
    return sure ? (await save.run(person, next)) !== undefined : false;
  };
  return { give, take, busy: save.busy || usual.busy };
}

const GIVE: Record<StaffRole, (person: Who, powers: ReactNode) => Question> = {
  TEACHER: ({ name }, powers) => ({
    title: `¿Nombrar instructor a ${name}?`,
    body: (
      <Stack gap={3}>
        <p>Desde ahora va a poder:</p>
        {powers}
        <p>Sigue con sus propios cursos. Lo que puede hacer se ajusta en Instructores.</p>
      </Stack>
    ),
    confirm: "Nombrar instructor"
  }),
  ADMIN: ({ name }, powers) => ({
    title: `¿Nombrar administrador a ${name}?`,
    body: (
      <Stack gap={3}>
        <p>Desde ahora va a poder:</p>
        {powers}
      </Stack>
    ),
    confirm: "Nombrar administrador"
  }),
  SUPERADMIN: ({ name }) => ({
    title: `¿Darle la superadministración a ${name}?`,
    body: `${firstName(name)} va a poder hacer todo: nombrar y quitar administradores, cambiar los ajustes de la plataforma y también quitarte a ti el acceso.`,
    confirm: "Dar superadministración",
    danger: true
  })
};

const TAKE: Record<StaffRole, (person: Who) => Question> = {
  TEACHER: ({ name }) => ({
    title: `¿Quitar a ${name} como instructor?`,
    body: "Ya no va a poder capacitar, reforzar ni liberar exámenes. Sus cursos y su historia se quedan, y sigue como colaborador.",
    confirm: "Quitar como instructor",
    danger: true
  }),
  ADMIN: ({ name, roles }) => ({
    title: `¿Quitar a ${name} como administrador?`,
    body: `Ya no va a poder entrar a la administración. Su cuenta sigue activa como ${roles.includes("TEACHER") ? "instructor" : "colaborador"} y su historia se queda.`,
    confirm: "Quitar como administrador",
    danger: true
  }),
  SUPERADMIN: ({ name }) => ({
    title: `¿Quitarle la superadministración a ${name}?`,
    body: "Se queda como administrador, con los permisos que decidas. Ya no va a poder nombrar administradores ni cambiar los ajustes.",
    confirm: "Quitar superadministración",
    danger: true
  })
};

/** Lo que alguien puede hacer, en palabras. */
export function PowerList({ items }: { items: Array<{ key: Permission; label: string }> }) {
  return (
    <ul className={styles.powers}>
      {items.map((item) => (
        <li key={item.key}>
          <Check aria-hidden />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
