"use client";

/**
 * Leer y cambiar datos desde una pantalla.
 *
 *   const courses = useApi<CourseCard[]>("/me/courses");
 *   return <Loaded of={courses}>{(items) => ...}</Loaded>;
 *
 *   const save = useAction((input: PersonInput) => api.put(`/people/${id}`, input), { ok: "Guardado" });
 *   <Button busy={save.busy} onClick={() => save.run(input)}>Guardar</Button>
 *
 * Lo del colaborador (sus cursos, sus clases, sus constancias) y las capacitaciones en sitio
 * quedan guardados en el teléfono para poder verlos sin señal.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import useSWR, { SWRConfig, useSWRConfig, type State } from "swr";
import { api, ApiProblem, withQuery, type Query } from "./api";
import { whenBackOnline } from "./connection";
import { isSharedPhone, onSessionEnd } from "./session";
import { toast } from "@/ui/toast";

// ---------------------------------------------------------------------------
// Leer
// ---------------------------------------------------------------------------

export type Loadable<T> = {
  data: T | undefined;
  /** Por qué no se pudo leer. Puede venir junto con `data`: lo último que se alcanzó a ver. */
  problem: ApiProblem | undefined;
  /** La primera vez, sin nada que enseñar todavía. */
  loading: boolean;
  refreshing: boolean;
  reload: () => Promise<unknown>;
  /** Cambia lo que se ve sin volver a pedirlo (con lo que ya regresó la API). */
  set: (next: T) => void;
};

const read = (key: string) => api.get<unknown>(key);
/** Solo vale la pena repetir lo que no llegó o falló del otro lado. */
const worthRetrying = (error: unknown) => error instanceof ApiProblem && (error.offline || error.status >= 500);

/** `path` en null: todavía no hay nada que pedir. */
export function useApi<T>(
  path: string | null,
  query?: Query,
  options: {
    /** Al cambiar los filtros deja lo anterior a la vista mientras llega lo nuevo. */
    keep?: boolean;
    /** Vuelve a preguntar cada tantos milisegundos, solo con la app a la vista. */
    every?: number;
  } = {}
): Loadable<T> {
  const key = path === null ? null : withQuery(path, query);
  const { cache } = useSWRConfig();
  const { data, error, isLoading, isValidating, mutate } = useSWR<unknown, ApiProblem>(key, read, {
    keepPreviousData: options.keep ?? false,
    refreshInterval: options.every ?? 0,
    shouldRetryOnError: worthRetrying
  });
  // Con `keep`, si lo nuevo no llegó, lo anterior ya no se enseña: son los resultados de otros filtros.
  const others = error !== undefined && key !== null && cache.get(key)?.data === undefined;
  return {
    data: (others ? undefined : data) as T | undefined,
    problem: error,
    loading: isLoading && data === undefined,
    refreshing: isValidating,
    reload: () => mutate(),
    set: useCallback((next: T) => void mutate(next, { revalidate: false }), [mutate])
  };
}

type Refresh = (...paths: string[]) => void;
let refreshScoped: Refresh = () => {};

/**
 * Vuelve a pedir lo que esté a la vista y empiece con alguna de esas rutas.
 * Se llama después de un cambio que se nota en otras pantallas: `refresh("/people", "/dashboard")`.
 */
export const refresh: Refresh = (...paths) => refreshScoped(...paths);

/**
 * Deja listo un dato antes de que se abra su pantalla. Con `from` lo pide en otra dirección y
 * lo guarda en la suya: así el teléfono ya trae la clase que sigue si se va la señal.
 */
let warmScoped: (path: string, from: string) => Promise<void> = async () => {};
export const warm = (path: string, from = path) => warmScoped(path, from).catch(() => {});

/** Lo que el teléfono ya trae de esa dirección, sin pedirlo. Undefined si nunca se abrió. */
let peekScoped: (path: string) => unknown = () => undefined;
export const peek = <T,>(path: string) => peekScoped(path) as T | undefined;

/** Deja puesto lo que ya regresó la API, para la pantalla que se va a abrir con eso. */
let fillScoped: (path: string, data: unknown) => void = () => {};
export const fill = (path: string, data: unknown) => fillScoped(path, data);

// ---------------------------------------------------------------------------
// Cambiar
// ---------------------------------------------------------------------------

export type Action<A extends unknown[], R> = {
  /** Undefined si falló: el motivo queda en `problem`. */
  run: (...args: A) => Promise<R | undefined>;
  busy: boolean;
  problem: ApiProblem | null;
  /** Qué corregir en cada campo. */
  fields: Record<string, string>;
  clear: () => void;
};

/**
 * Una acción que manda algo a la API. Dos toques seguidos no la mandan dos veces.
 * El error sale en un aviso flotante. Con `inline`, la pantalla lo pone junto al botón
 * (`<Problem of={save.problem} />`).
 */
export function useAction<A extends unknown[], R>(
  work: (...args: A) => Promise<R>,
  options: { ok?: string | ((result: R) => string | null); onDone?: (result: R) => void; inline?: boolean } = {}
): Action<A, R> {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ApiProblem | null>(null);
  const running = useRef(false);
  const latest = useRef({ work, options });
  latest.current = { work, options };

  const run = useCallback(async (...args: A): Promise<R | undefined> => {
    if (running.current) {
      return undefined;
    }
    running.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const result = await latest.current.work(...args);
      const { ok, onDone } = latest.current.options;
      const message = typeof ok === "function" ? ok(result) : ok;
      if (message) {
        toast.ok(message);
      }
      onDone?.(result);
      return result;
    } catch (error) {
      const found = asProblem(error);
      setProblem(found);
      if (!latest.current.options.inline && found.status !== 401 && found.code !== "OTHER_SESSION") {
        toast.error(found.message);
      }
      return undefined;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  return { run, busy, problem, fields: problem?.fields ?? {}, clear: useCallback(() => setProblem(null), []) };
}

export function asProblem(error: unknown): ApiProblem {
  if (error instanceof ApiProblem) {
    return error;
  }
  console.error(error);
  return new ApiProblem("Algo falló en la app. Inténtalo otra vez.", -1);
}

// ---------------------------------------------------------------------------
// Guardado en el teléfono
// ---------------------------------------------------------------------------

const SAVED = "tsc_datos";
const FOR_LATER = ["/me/home", "/me/courses", "/me/growth", "/me/certificates", "/me/notices", "/me/announcements", "/me/sessions", "/courses/", "/lessons/", "/certificates/", "/sessions"];
const SAVED_MAX = 1_500_000;

type Saved = { userId: string; version: string | undefined; items: Array<[string, unknown]> };

function readSaved(userId: string): Map<string, State<unknown, unknown>> {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED) ?? "null") as Saved | null;
    // Otra persona u otra versión de la app: los datos pueden tener otra forma.
    if (saved?.userId === userId && saved.version === process.env.NEXT_PUBLIC_VERSION) {
      return new Map(saved.items.map(([key, data]) => [key, { data }]));
    }
  } catch {
    // Lo guardado no se entiende: se empieza de cero.
  }
  return new Map();
}

function writeSaved(userId: string, cache: Map<string, State<unknown, unknown>>) {
  if (isSharedPhone()) {
    return;
  }
  const items: Saved["items"] = [];
  let size = 0;
  // Del más reciente al más viejo, hasta donde quepa.
  for (const [key, value] of [...cache].reverse()) {
    if (value.data !== undefined && FOR_LATER.some((path) => key.startsWith(path))) {
      size += JSON.stringify(value.data).length;
      if (size > SAVED_MAX) {
        break;
      }
      items.push([key, value.data]);
    }
  }
  try {
    localStorage.setItem(SAVED, JSON.stringify({ userId, version: process.env.NEXT_PUBLIC_VERSION, items: items.reverse() } satisfies Saved));
  } catch {
    // Sin espacio en el teléfono: la app funciona igual con señal.
  }
}

if (typeof window !== "undefined") {
  onSessionEnd(() => localStorage.removeItem(SAVED));
}

/** Los datos de una persona. Va con `key={userId}`: al cambiar de cuenta empieza de cero. */
export function DataProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [cache] = useState(() => readSaved(userId));
  useEffect(() => {
    let left = false;
    const stop = onSessionEnd(() => {
      left = true;
    });
    const save = () => {
      if (!left && document.visibilityState === "hidden") {
        writeSaved(userId, cache);
      }
    };
    const timer = setInterval(() => !left && writeSaved(userId, cache), 60_000);
    document.addEventListener("visibilitychange", save);
    return () => {
      stop();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", save);
    };
  }, [cache, userId]);
  return (
    <SWRConfig
      value={{
        provider: () => cache,
        focusThrottleInterval: 15_000,
        dedupingInterval: 1500,
        errorRetryCount: 3,
        // De eso se encarga connection.ts, que comprueba que la señal sirva de verdad.
        revalidateOnReconnect: false
      }}
    >
      <Bridge />
      {children}
    </SWRConfig>
  );
}

function Bridge() {
  const { mutate, cache } = useSWRConfig();
  useEffect(() => {
    refreshScoped = (...paths) => {
      void mutate((key) => typeof key === "string" && paths.some((path) => key.startsWith(path)));
    };
    warmScoped = async (path, from) => {
      if (cache.get(path)?.data === undefined) {
        const data = await read(from);
        await mutate(path, (current: unknown) => current ?? data, { revalidate: false });
      }
    };
    peekScoped = (path) => cache.get(path)?.data;
    fillScoped = (path, data) => void mutate(path, data, { revalidate: false });
    return whenBackOnline(() => refreshScoped("/"));
  }, [mutate, cache]);
  return null;
}
