"use client";

/** Suspender y reactivar la cuenta de alguien, con su pregunta. Lo usan el expediente y el personal. */
import { api } from "@/lib/api";
import type { Ok, PersonRef, UserStatus } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { confirmAction, toast } from "@/ui";

/** Lo que cambia en otras pantallas cuando cambia una cuenta. */
export const refreshAccounts = () => refresh("/people", "/staff", "/services", "/dashboard");

export function useAccountStatus(person: Pick<PersonRef, "id" | "name">) {
  const save = useAction((status: Extract<UserStatus, "ACTIVE" | "DISABLED">) => api.put<Ok>(`/people/${person.id}/status`, { status }), {
    onDone: refreshAccounts
  });
  const suspend = async () => {
    const sure = await confirmAction({
      title: `¿Suspender la cuenta de ${person.name}?`,
      body: "Se cierran sus sesiones y ya no puede entrar. Su historia y sus constancias se guardan, y la puedes reactivar cuando quieras.",
      confirm: "Suspender cuenta",
      danger: true
    });
    if (sure && (await save.run("DISABLED"))) {
      toast.ok(`La cuenta de ${person.name} quedó suspendida.`);
    }
  };
  const reactivate = async () => {
    if (await save.run("ACTIVE")) {
      toast.ok(`La cuenta de ${person.name} ya está activa otra vez.`);
    }
  };
  return { suspend, reactivate, busy: save.busy };
}
