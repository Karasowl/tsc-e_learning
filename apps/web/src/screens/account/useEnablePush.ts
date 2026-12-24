"use client";

import { useAction } from "@/lib/data";
import { enablePush } from "@/lib/push";
import { toast } from "@/ui";

/** Pide permiso y enciende los avisos aquí. Va en el toque de un botón: el teléfono solo pregunta así. */
export const useEnablePush = () =>
  useAction(enablePush, {
    ok: (next) => (next === "on" ? "Avisos encendidos." : null),
    onDone: (next) => {
      if (next === "off") {
        toast.info("Para encenderlos, elige Permitir cuando te lo pregunten.");
      }
    }
  });
