"use client";

/**
 * Las direcciones de la app. Cada pantalla tiene la suya (src/routes.tsx), el botón de atrás
 * del teléfono funciona, y cambiar de pantalla no espera a la red.
 *
 *   <Link href="/cursos">Cursos</Link>
 *   navigate(`/cursos/${id}`)
 *   const { id } = useParams<"id">();
 *   const [query, setQuery] = useQuery({ search: "", status: "", page: "1" });
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type AnchorHTMLAttributes
} from "react";

export type Place = { path: string; search: string };
type Entry = { tscKey?: string; tscDepth?: number };

const NOWHERE: Place = { path: "", search: "" };

let place: Place = NOWHERE;
let href = "";
let entry: Entry = {};
let waiting = false;
type Guard = { ask: () => Promise<boolean>; onlyBack: boolean };
/** Lo que hay que preguntar antes de salir. Puede ser más de una cosa: texto sin guardar y un video a medio subir. */
const guards = new Set<Guard>();
let asking = false;
let preload: (path: string) => Promise<unknown> | void = () => {};
const listeners = new Set<() => void>();
const scrolls = new Map<string, number>();

const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const newKey = () => Math.random().toString(36).slice(2, 10);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function read(): Place {
  return { path: location.pathname.replace(/\/+$/, "") || "/", search: location.search };
}

function sync() {
  const next = read();
  href = location.href;
  entry = (history.state ?? {}) as Entry;
  if (next.path !== place.path || next.search !== place.search) {
    place = next;
  }
  tell();
}

export function usePlace(): Place {
  return useSyncExternalStore(
    subscribe,
    () => place,
    () => NOWHERE
  );
}

/** Está cargando la pantalla a la que va. */
export function useNavigating(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => waiting,
    () => false
  );
}

/** Se llama una vez al abrir la app. `load` trae por adelantado el código de una pantalla. */
export function startRouter(load: typeof preload) {
  preload = load;
  history.scrollRestoration = "manual";
  if (!(history.state as Entry | null)?.tscKey) {
    history.replaceState({ ...(history.state ?? {}), tscKey: newKey(), tscDepth: 0 }, "", location.href);
  }
  sync();
  const onPop = () => {
    if (guards.size > 0 && read().path !== place.path) {
      // El navegador ya cambió la dirección: se regresa a donde estaba y se pregunta.
      history.pushState(entry, "", href);
      void mayLeave({ back: true }).then((ok) => {
        if (ok) {
          guards.clear();
          history.back();
        }
      });
      return;
    }
    if (entry.tscKey) {
      scrolls.set(entry.tscKey, window.scrollY);
    }
    sync();
    restoreScroll(scrolls.get(entry.tscKey ?? "") ?? 0);
  };
  window.addEventListener("popstate", onPop);
  return () => window.removeEventListener("popstate", onPop);
}

/** Vuelve a donde iba la persona. Los datos pueden tardar: insiste hasta que la página mida lo suficiente. */
function restoreScroll(top: number) {
  const until = performance.now() + 1500;
  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  for (const type of ["wheel", "touchstart", "keydown"]) {
    window.addEventListener(type, stop, { once: true, passive: true });
  }
  const step = () => {
    if (stopped) {
      return;
    }
    window.scrollTo(0, top);
    if (Math.abs(window.scrollY - top) > 2 && performance.now() < until) {
      requestAnimationFrame(step);
    }
  };
  requestAnimationFrame(step);
}

export type NavigateOptions = {
  /** No deja la pantalla actual en el historial. */
  replace?: boolean;
  /** Conserva el desplazamiento de la página. */
  keepScroll?: boolean;
};

export async function navigate(target: string, options: NavigateOptions = {}): Promise<void> {
  const url = new URL(target, location.href);
  if (url.origin !== location.origin) {
    location.assign(url);
    return;
  }
  const changes = url.pathname !== location.pathname;
  if (changes) {
    if (!(await mayLeave())) {
      return;
    }
    guards.clear();
  }
  // Un instante para que llegue el código de la pantalla: casi siempre ya está.
  const loading = changes ? preload(url.pathname) : undefined;
  if (loading) {
    const shown = setTimeout(() => {
      waiting = true;
      tell();
    }, 120);
    await Promise.race([loading, wait(900)]).catch(() => {});
    clearTimeout(shown);
    waiting = false;
  }
  if (entry.tscKey) {
    scrolls.set(entry.tscKey, window.scrollY);
  }
  const to = url.pathname + url.search + url.hash;
  const depth = entry.tscDepth ?? 0;
  if (options.replace || to === location.pathname + location.search + location.hash) {
    history.replaceState({ tscKey: entry.tscKey ?? newKey(), tscDepth: depth }, "", to);
  } else {
    history.pushState({ tscKey: newKey(), tscDepth: depth + 1 }, "", to);
  }
  sync();
  if (!options.keepScroll) {
    window.scrollTo(0, 0);
  }
}

/** Regresa a la pantalla anterior. Si se entró directo por un enlace, va a `fallback`. */
export function goBack(fallback: string) {
  if ((entry.tscDepth ?? 0) > 0) {
    history.back();
  } else {
    void navigate(fallback, { replace: true });
  }
}

/**
 * Mientras `active` sea cierto pregunta antes de salir de la pantalla, por donde sea: un
 * enlace, el menú, el botón de atrás o cerrar la pestaña. `onlyBack` es para las ventanas:
 * tapan los enlaces de la página, y lo que ellas mismas abren al guardar no se pregunta.
 */
export function useLeaveGuard(active: boolean, ask: () => Promise<boolean>, { onlyBack = false } = {}) {
  const latest = useRef(ask);
  latest.current = ask;
  useEffect(() => {
    if (!active) {
      return;
    }
    const mine: Guard = { ask: () => latest.current(), onlyBack };
    guards.add(mine);
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => {
      guards.delete(mine);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [active, onlyBack]);
}

/** Para lo que cambia sin salir de la pantalla, como una pestaña: pregunta igual que al salir. */
export async function mayLeave({ back = false } = {}): Promise<boolean> {
  // Con la pregunta abierta, otro toque de atrás no abre una segunda encima.
  if (asking) {
    return false;
  }
  asking = true;
  try {
    for (const { ask, onlyBack } of [...guards]) {
      if ((back || !onlyBack) && !(await ask())) {
        return false;
      }
    }
    return true;
  } finally {
    asking = false;
  }
}

/** Trae por adelantado lo que hace falta para abrir esa dirección. Si no se puede, se vuelve a pedir al abrirla. */
export const prepare = (target: string) => void Promise.resolve(preload(target.split(/[?#]/)[0] ?? target)).catch(() => {});

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string } & NavigateOptions;

/** Un enlace normal (se puede copiar o abrir en otra pestaña) que no recarga la app. */
export function Link({ href: target, replace, keepScroll, onClick, onPointerEnter, ...rest }: LinkProps) {
  const outside = !target.startsWith("/") || rest.target === "_blank";
  return (
    <a
      {...rest}
      href={target}
      {...(outside ? { rel: "noopener noreferrer" } : {})}
      onPointerEnter={(event) => {
        onPointerEnter?.(event);
        if (!outside) {
          prepare(target);
        }
      }}
      onClick={(event) => {
        onClick?.(event);
        const special = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
        if (!event.defaultPrevented && !special && !outside) {
          event.preventDefault();
          void navigate(target, { ...(replace ? { replace } : {}), ...(keepScroll ? { keepScroll } : {}) });
        }
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Lo que trae la dirección
// ---------------------------------------------------------------------------

/** "/cursos/:id" contra "/cursos/abc" da { id: "abc" }. Null si no es esa. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split("/");
  const have = path.split("/");
  if (want.length !== have.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (const [index, piece] of want.entries()) {
    const value = have[index] ?? "";
    if (piece.startsWith(":")) {
      if (!value) {
        return null;
      }
      try {
        params[piece.slice(1)] = decodeURIComponent(value);
      } catch {
        return null;
      }
    } else if (piece !== value) {
      return null;
    }
  }
  return params;
}

export const ParamsContext = createContext<Record<string, string>>({});

export function useParams<Name extends string>(): Record<Name, string> {
  return useContext(ParamsContext) as Record<Name, string>;
}

/**
 * Filtros, pestaña y página que viven en la dirección: se pueden compartir y sobreviven a
 * ir y volver. Cambiar un filtro regresa a la primera página.
 */
export function useQuery<T extends Record<string, string>>(
  defaults: T
): [T, (patch: Partial<T>, options?: { push?: boolean }) => void] {
  const { search } = usePlace();
  const base = useRef(defaults).current;
  const values = useMemo(() => {
    const params = new URLSearchParams(search);
    const read = (key: string) => {
      const value = params.get(key);
      // Una página que no es un número no lleva a ninguna parte.
      return key === "page" && value !== null && !/^[1-9]\d{0,5}$/.test(value) ? null : value;
    };
    return Object.fromEntries(Object.entries(base).map(([key, value]) => [key, read(key) ?? value])) as T;
  }, [base, search]);
  const change = useCallback(
    (patch: Partial<T>, options: { push?: boolean } = {}) => {
      const params = new URLSearchParams(location.search);
      const next: Record<string, string | undefined> = { ...("page" in base && !("page" in patch) ? { page: base.page } : {}), ...patch };
      for (const [key, value] of Object.entries(next)) {
        if (value === undefined || value === base[key]) {
          params.delete(key);
        } else {
          params.set(key, value);
        }
      }
      const text = params.toString();
      void navigate(`${location.pathname}${text ? `?${text}` : ""}`, { replace: !options.push, keepScroll: true });
    },
    [base]
  );
  return [values, change];
}

/** Nombre de la pantalla en la pestaña del navegador y para quien usa lector de pantalla. */
export function useTitle(title: string | null | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · TSC Capacita` : "TSC Capacita";
  }, [title]);
}
