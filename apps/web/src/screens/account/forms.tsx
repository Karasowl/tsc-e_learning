"use client";

/** Lo que comparten los formularios de la cuenta: revisar antes de mandar y corregir sin buscar. */
import { useEffect, useRef, type ReactNode } from "react";
import { ApiProblem } from "@/lib/api";
import { PASSWORD_MIN } from "@/lib/contract";
import { Problem } from "@/ui";

/** Lo que falta sale en su campo, igual que si lo dijera la API. */
export function check(fields: Record<string, string | false>) {
  const missing = Object.fromEntries(Object.entries(fields).filter((entry): entry is [string, string] => entry[1] !== false));
  const [first] = Object.values(missing);
  if (first) {
    throw new ApiProblem(first, 400, "VALIDATION", missing);
  }
}

export const shortPassword = (password: string) => password.length < PASSWORD_MIN && `Escribe al menos ${PASSWORD_MIN} caracteres.`;

/**
 * Al fallar, el foco va a lo que hay que corregir y queda seleccionado: solo hay que volver a
 * escribir. `field` es para un error que la API no le pone a ningún campo.
 */
export function useCorrection<T extends HTMLElement>(problem: ApiProblem | null, field?: string) {
  const box = useRef<T>(null);
  useEffect(() => {
    const input = problem && box.current?.querySelector<HTMLInputElement>(field ? `[name="${field}"]` : "input[aria-invalid]");
    if (input) {
      input.focus();
      input.select();
    }
  }, [problem, field]);
  return box;
}

/** Junto al botón va solo lo que no salió ya en un campo. */
export const LooseProblem = ({ of, action }: { of: ApiProblem | null; action?: ReactNode }) => (
  <Problem of={of && Object.keys(of.fields).length === 0 ? of : null} action={action} />
);

/** No se ve. Le dice al teléfono con qué dato guardar la contraseña nueva, para que la ofrezca bien al entrar. */
export const KeepWith = ({ identifier }: { identifier: string }) => (
  <input type="text" name="username" autoComplete="username" value={identifier} readOnly hidden />
);
