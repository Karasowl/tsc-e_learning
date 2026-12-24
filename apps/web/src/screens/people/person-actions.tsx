"use client";

/**
 * Lo que se le puede hacer a una persona desde su expediente: sus datos, su servicio, su
 * acceso, su papel y su cuenta. Regresa el menú y las ventanas que abre.
 */
import { useState } from "react";
import { GraduationCap, MapPin, Pencil, RotateCcw, Trash2, UserMinus, UserX } from "lucide-react";
import { api } from "@/lib/api";
import type { Ok, PersonFile } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { navigate } from "@/lib/router";
import { useAccessLink } from "@/parts/access";
import { confirmAction, toast, type MenuItem } from "@/ui";
import { refreshAccounts, useAccountStatus } from "./account-status";
import { MoveDialog } from "./MoveDialog";
import { PersonForm } from "./PersonForm";
import { useRoleChange } from "./role-change";

export function usePersonActions(file: PersonFile) {
  const { person } = file;
  const access = useAccessLink();
  const roles = useRoleChange(access);
  const [open, setOpen] = useState<"edit" | "move" | null>(null);
  const close = () => setOpen(null);

  const { suspend, reactivate, busy: changing } = useAccountStatus(person);
  const remove = useAction(() => api.delete<Ok>(`/people/${person.id}`), {
    ok: `Se eliminó la cuenta de ${person.name}.`,
    // Primero se sale de su expediente: si no, se volvería a pedir a alguien que ya no existe.
    onDone: () => void navigate("/gestion/personas", { replace: true }).then(refreshAccounts)
  });

  const erase = async () => {
    const sure = await confirmAction({
      title: `¿Eliminar la cuenta de ${person.name}?`,
      body: "Es para altas por error. Se borran sus datos y su enlace, y no se puede deshacer.",
      confirm: "Eliminar cuenta",
      danger: true
    });
    if (sure) {
      await remove.run();
    }
  };
  const teaches = person.roles.includes("TEACHER");
  const toggleTeacher = async () => {
    const done = teaches ? await roles.take(person, "TEACHER") : await roles.give(person, "TEACHER");
    if (done && !teaches) {
      toast.ok(`${person.name} ya está en Instructores.`, { label: "Ver sus permisos", run: () => void navigate(`/gestion/instructores?ver=${person.id}`) });
    } else if (done) {
      toast.ok(`${person.name} ya no está en Instructores.`);
    }
  };

  const suspended = person.status === "DISABLED";
  // Solo una cuenta que nadie usó y sin nada a su nombre. La API lo vuelve a comprobar.
  const unused =
    person.status === "INVITED" &&
    !person.lastLoginAt &&
    file.attempts.length + file.certificates.length + file.externalCertificates.length + file.sessions.length === 0 &&
    file.assignments.every((row) => row.progressPercent === 0 && !row.trainedAt && !row.accredited);
  const items: MenuItem[] = [
    ...(person.canEdit
      ? [
          { label: "Editar datos", icon: Pencil, onSelect: () => setOpen("edit") },
          { label: person.service ? "Cambiar de servicio" : "Asignarle un servicio", icon: MapPin, onSelect: () => setOpen("move") },
          ...(suspended ? [] : (["line", ...access.menu(person)] satisfies MenuItem[]))
        ]
      : []),
    ...(!suspended && person.grantableRoles.includes("TEACHER")
      ? ([
          "line",
          {
            label: teaches ? "Quitar como instructor" : "Nombrar instructor",
            ...(teaches ? {} : { hint: "Para que capacite y refuerce" }),
            icon: teaches ? UserMinus : GraduationCap,
            onSelect: () => void toggleTeacher()
          }
        ] satisfies MenuItem[])
      : []),
    ...(person.canEdit
      ? ([
          "line",
          suspended
            ? { label: "Reactivar cuenta", icon: RotateCcw, onSelect: () => void reactivate() }
            : { label: "Suspender cuenta", hint: "Para quien ya no trabaja aquí", icon: UserX, danger: true, onSelect: () => void suspend() },
          unused && { label: "Eliminar cuenta", hint: "Si se dio de alta por error", icon: Trash2, danger: true, onSelect: () => void erase() }
        ] satisfies MenuItem[])
      : [])
  ];

  return {
    items: items[0] === "line" ? items.slice(1) : items,
    edit: () => setOpen("edit"),
    move: () => setOpen("move"),
    reactivate,
    sendAccess: () => void access.open(person),
    busy: changing || remove.busy || roles.busy || access.busy,
    dialogs: (
      <>
        {open === "edit" ? (
          <PersonForm
            person={person}
            onClose={close}
            onSaved={(_, { linkExpired }) =>
              linkExpired
                ? toast.info("Datos guardados. Su enlace anterior ya no sirve.", { label: "Mandar uno nuevo", run: () => void access.open(person) })
                : toast.ok("Datos guardados.")
            }
          />
        ) : null}
        {open === "move" ? <MoveDialog person={person} onClose={close} /> : null}
        {access.dialog}
      </>
    )
  };
}
