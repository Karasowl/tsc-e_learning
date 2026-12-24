"use client";

/**
 * Abrir la sesión, sabiendo si el teléfono es de todos. En la caseta casi siempre es el mismo
 * aparato, así que recuerda la respuesta para la siguiente persona que entre en él.
 */
import { useState } from "react";
import type { Session } from "@/lib/contract";
import { useMedia } from "@/lib/hooks";
import { openSession } from "@/lib/session";
import { Check } from "@/ui";

const REMEMBERED = "tsc_compartido";

function remembered(): boolean {
  try {
    return localStorage.getItem(REMEMBERED) === "1";
  } catch {
    return false;
  }
}

function remember(shared: boolean) {
  try {
    if (shared) {
      localStorage.setItem(REMEMBERED, "1");
    } else {
      localStorage.removeItem(REMEMBERED);
    }
  } catch {
    // El navegador no deja guardar: se vuelve a preguntar la próxima vez.
  }
}

export function useSharedPhone() {
  const [shared, setShared] = useState(remembered);
  const computer = useMedia("(pointer: fine)");
  return {
    shared,
    open: (session: Session) => {
      remember(shared);
      openSession(session, { shared });
    },
    field: (
      <Check
        label={computer ? "Esta computadora la usan varias personas" : "Este teléfono lo usan varias personas"}
        hint="Tu sesión no se guarda y se cierra sola a los 20 minutos sin uso."
        checked={shared}
        onChange={setShared}
      />
    )
  };
}
