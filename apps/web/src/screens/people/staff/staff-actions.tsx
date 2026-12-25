"use client";

/** Lo que se le puede hacer a alguien del personal: su acceso, sus sesiones, su papel y su cuenta. */
import { FileUser, GraduationCap, LogOut, RotateCcw, ShieldCheck, ShieldMinus, ShieldPlus, UserMinus, UserX } from "lucide-react";
import { api } from "@/lib/api";
import type { Ok, StaffRow } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { navigate } from "@/lib/router";
import { can, isSuperAdmin, useMe } from "@/lib/session";
import { useAccessLink } from "@/parts/access";
import { confirmAction, toast, type MenuItem } from "@/ui";
import { useAccountStatus } from "../account-status";
import { useRoleChange } from "../role-change";
import { isSuper, roleOf } from "./words";

export function useStaffActions(person: StaffRow, back: string) {
  const me = useMe();
  const access = useAccessLink();
  const account = useAccountStatus(person);
  const roles = useRoleChange(access);
  const sessions = useAction(() => api.post<Ok>(`/staff/${person.id}/close-sessions`), {
    ok: `Se cerró la sesión de ${person.name} en todos sus aparatos.`
  });

  const top = isSuperAdmin(me);
  const mine = person.id === me.id;
  /** Sus datos, su acceso y su cuenta. */
  const manageable = person.manageable && can(me, "PEOPLE_MANAGE");
  /** El papel de quien administra solo lo cambia la superadministración. */
  const demotable = !mine && (top || roleOf(person) === "TEACHER");
  const suspended = person.status === "DISABLED";
  const teaches = person.roles.includes("TEACHER");
  const administers = person.roles.includes("ADMIN");

  const closeSessions = async () => {
    const sure = await confirmAction({
      title: `¿Cerrar la sesión de ${person.name} en todos sus aparatos?`,
      body: "Sirve si perdió su teléfono o dejó su cuenta abierta en otra computadora. Puede volver a entrar con su contraseña.",
      confirm: "Cerrar sus sesiones"
    });
    if (sure) {
      await sessions.run();
    }
  };
  /** Al quitarle el papel ya no sale en esta lista: se regresa a ella. */
  const take = async (role: "TEACHER" | "ADMIN", said: string) => {
    if (await roles.take(person, role)) {
      toast.ok(said);
      void navigate(back, { replace: true });
    }
  };
  const give = async (role: "TEACHER" | "ADMIN" | "SUPERADMIN", said: string) => {
    if (await roles.give(person, role)) {
      toast.ok(said);
    }
  };

  const items: MenuItem[] = [
    can(me, "PEOPLE_VIEW") && { label: "Ver su expediente", icon: FileUser, href: `/gestion/personas/${person.id}` },
    ...(manageable && !suspended ? (["line", ...access.menu(person)] satisfies MenuItem[]) : []),
    ...(top && !mine && !suspended
      ? ([
          {
            label: "Cerrar sus sesiones",
            hint: "En todos sus aparatos",
            icon: LogOut,
            onSelect: () => void closeSessions()
          },
          "line",
          !teaches && {
            label: "Nombrar también instructor",
            icon: GraduationCap,
            onSelect: () => void give("TEACHER", `${person.name} ya está en Instructores.`)
          },
          !administers && {
            label: "Nombrar administrador",
            icon: ShieldPlus,
            onSelect: () => void give("ADMIN", `${person.name} ya está en Administradores.`)
          },
          administers &&
            !isSuper(person) && {
              label: "Dar superadministración",
              hint: "Va a poder hacer todo",
              icon: ShieldCheck,
              onSelect: () => void give("SUPERADMIN", `${person.name} ya tiene la superadministración.`)
            }
        ] satisfies MenuItem[])
      : []),
    ...(manageable || demotable ? (["line"] satisfies MenuItem[]) : []),
    ...(demotable
      ? ([
          isSuper(person) && {
            label: "Quitar superadministración",
            icon: ShieldMinus,
            danger: true,
            onSelect: () =>
              void roles.take(person, "SUPERADMIN").then((done) => done && toast.ok(`${person.name} sigue en Administradores, sin la superadministración.`))
          },
          administers &&
            !isSuper(person) && {
              label: "Quitar como administrador",
              icon: ShieldMinus,
              danger: true,
              onSelect: () => void take("ADMIN", `${person.name} ya no está en Administradores.`)
            },
          teaches && {
            label: "Quitar como instructor",
            icon: UserMinus,
            danger: true,
            onSelect: () => void take("TEACHER", `${person.name} ya no está en Instructores.`)
          }
        ] satisfies MenuItem[])
      : []),
    manageable &&
      (suspended
        ? { label: "Reactivar cuenta", icon: RotateCcw, onSelect: () => void account.reactivate() }
        : { label: "Suspender cuenta", hint: "Para quien ya no trabaja aquí", icon: UserX, danger: true, onSelect: () => void account.suspend() })
  ];
  return {
    items: items.filter(Boolean),
    access,
    reactivate: manageable && suspended ? account.reactivate : null,
    sendAccess: manageable && person.status === "INVITED" ? () => void access.open(person) : null,
    busy: account.busy || access.busy || sessions.busy || roles.busy
  };
}
