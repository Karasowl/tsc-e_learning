"use client";

/**
 * Formularios que saben qué cambió.
 *
 *   const form = useForm({ name: client.name, notes: client.notes ?? "" });
 *   <TextField label="Nombre" {...form.field("name")} />
 *   form.dirty        hay algo sin guardar
 *   form.changes      solo lo que cambió, para mandar eso y nada más
 *   form.reset(next)  lo guardado pasa a ser el punto de partida
 *
 * Dos formas de guardar: con botón (`<SaveBar>`) o solo (`useAutosave`). Las dos preguntan
 * antes de salir si quedó algo pendiente.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ApiProblem } from "./api";
import { whenBackOnline } from "./connection";
import { asProblem } from "./data";
import { useLeaveGuard } from "./router";
import { confirmLeave } from "@/ui/dialog";

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export type Form<T extends object> = {
  values: T;
  set: (patch: Partial<T>) => void;
  /** `value` y `onChange` de un campo, listos para ponerse en él. */
  field: <K extends keyof T>(key: K) => { value: T[K]; onChange: (value: T[K]) => void };
  dirty: boolean;
  changes: Partial<T>;
  /** Sin valor, regresa a lo último guardado. */
  reset: (next?: T) => void;
  /** Da por guardado eso, sin tocar lo que se haya escrito después. */
  settle: (saved: Partial<T>) => void;
};

export function useForm<T extends object>(initial: T): Form<T> {
  const [base, setBase] = useState(initial);
  const [values, setValues] = useState(initial);
  const changes = useMemo(
    () => Object.fromEntries(Object.entries(values).filter(([key, value]) => !same(value, base[key as keyof T]))) as Partial<T>,
    [values, base]
  );
  const set = useCallback((patch: Partial<T>) => setValues((current) => ({ ...current, ...patch })), []);
  return {
    values,
    changes,
    dirty: Object.keys(changes).length > 0,
    set,
    field: (key) => ({ value: values[key], onChange: (value) => set({ [key]: value } as unknown as Partial<T>) }),
    reset: useCallback(
      (next?: T) => {
        if (next) {
          setBase(next);
        }
        setValues(next ?? base);
      },
      [base]
    ),
    settle: useCallback((saved: Partial<T>) => setBase((current) => ({ ...current, ...saved })), [])
  };
}

/** Pregunta antes de salir de la pantalla si hay cambios. */
export const useDirtyGuard = (dirty: boolean) => useLeaveGuard(dirty, confirmLeave);

export type Autosave = {
  state: "saved" | "waiting" | "saving" | "failed";
  problem: ApiProblem | null;
  /** Guarda ya, sin esperar. Falso si no se pudo. */
  flush: () => Promise<boolean>;
};

/**
 * Guarda solo, un momento después de dejar de escribir. Manda nada más lo que cambió, nunca
 * dos guardados a la vez, y si se va la señal lo intenta otra vez cuando regresa.
 */
export function useAutosave<T extends object>(
  form: Form<T>,
  save: (changes: Partial<T>) => Promise<unknown>,
  /** `ready` en falso: lo escrito todavía no se puede guardar (falta el título, por ejemplo). */
  { wait = 1200, ready = true }: { wait?: number; ready?: boolean } = {}
): Autosave {
  const [state, setState] = useState<Autosave["state"]>("saved");
  const [problem, setProblem] = useState<ApiProblem | null>(null);
  const running = useRef<Promise<boolean> | null>(null);
  const latest = useRef({ form, save, ready });
  latest.current = { form, save, ready };

  const flush = useCallback(async (): Promise<boolean> => {
    if (running.current) {
      await running.current;
    }
    const { form: current, save: send, ready: can } = latest.current;
    const { changes } = current;
    if (Object.keys(changes).length === 0) {
      return true;
    }
    if (!can) {
      return false;
    }
    setState("saving");
    running.current = send(changes).then(
      () => {
        current.settle(changes);
        setProblem(null);
        setState("saved");
        return true;
      },
      (error: unknown) => {
        setProblem(asProblem(error));
        setState("failed");
        return false;
      }
    );
    const ok = await running.current;
    running.current = null;
    return ok;
  }, []);

  const { values, dirty } = form;
  useEffect(() => {
    if (!dirty) {
      return;
    }
    setState((now) => (now === "saving" ? now : "waiting"));
    const timer = setTimeout(() => void flush(), wait);
    return () => clearTimeout(timer);
  }, [values, dirty, ready, wait, flush]);

  useEffect(() => whenBackOnline(() => void flush()), [flush]);

  // Al salir guarda primero. Solo pregunta si de verdad no se pudo.
  useLeaveGuard(dirty, async () => (await flush()) || confirmLeave());

  return { state, problem, flush };
}
