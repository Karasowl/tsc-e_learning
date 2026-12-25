"use client";

/**
 * La sesión de quien entró: se guarda en el teléfono, se comparte entre pestañas y se
 * renueva sola con el uso.
 *
 * En un teléfono compartido vive solo mientras la app está abierta (sessionStorage), dura
 * un turno y se cierra si nadie lo usa. En el propio, se queda guardada.
 */
import { useSyncExternalStore } from "react";
import type { Me, Permission, Role, Session } from "./contract";

const TOKEN = "tsc_token";
const USER = "tsc_user";
const UNTIL = "tsc_hasta";
const MINUTE = 60_000;

export type SessionState = {
  /** starting: aún no se sabe. checking: hay sesión guardada y falta confirmar quién es. */
  status: "starting" | "checking" | "in" | "out";
  me: Me | null;
  /** Por qué se cerró sola, para decirlo en la entrada. idle: nadie usó un teléfono compartido. */
  ended: "expired" | "idle" | null;
  /** Falso mientras `me` es lo que se guardó la última vez: su papel o sus permisos pudieron cambiar. */
  confirmed: boolean;
};

const STARTING: SessionState = { status: "starting", me: null, ended: null, confirmed: false };

let state: SessionState = STARTING;
let token: string | null = null;
let shared = false;
let turn = 0;
let awakeUntil = 0;
const listeners = new Set<() => void>();
const onEnd = new Set<(wasShared: boolean) => void>();

function set(next: SessionState) {
  state = next;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Lo que haya que limpiar cuando alguien sale (datos guardados, exámenes). */
export function onSessionEnd(clean: (wasShared: boolean) => void) {
  onEnd.add(clean);
  return () => {
    onEnd.delete(clean);
  };
}

export const currentToken = () => token;
export const currentUserId = () => state.me?.id ?? null;
export const isSharedPhone = () => shared;
/** Cambia cada vez que entra o sale alguien. Lo que se pidió en otro turno ya no es de quien está aquí. */
export const sessionTurn = () => turn;
export const sessionState = () => state;

export function useSessionState(): SessionState {
  return useSyncExternalStore(subscribe, sessionState, () => STARTING);
}

/** La persona que tiene la sesión. Solo se usa dentro de pantallas que piden sesión. */
export function useMe(): Me {
  const { me } = useSessionState();
  if (!me) {
    throw new Error("Esta pantalla pide sesión");
  }
  return me;
}

export const hasRole = (me: Me, role: Role) => me.roles.includes(role);
export const isSuperAdmin = (me: Me) => hasRole(me, "SUPERADMIN");
export const isAdmin = (me: Me) => hasRole(me, "ADMIN") || isSuperAdmin(me);
export const isStaff = (me: Me) => isAdmin(me) || hasRole(me, "TEACHER");
/** Con cualquiera de esos permisos. El superadministrador los tiene todos. */
export const can = (me: Me, ...permissions: Permission[]) =>
  isSuperAdmin(me) || permissions.some((permission) => me.permissions.includes(permission));
/** Cómo va cada quien en sus cursos lo ve quien consulta expedientes y quien asigna o refuerza. */
export const seesProgress = (me: Me) => can(me, "PEOPLE_VIEW", "ASSIGNMENTS_MANAGE", "TRAINING_RELEASE");

// ---------------------------------------------------------------------------
// Guardar y leer
// ---------------------------------------------------------------------------

/** Hay navegadores que no dejan guardar nada (modo privado, memoria llena). La app sigue. */
function attempt<T>(work: () => T): T | null {
  try {
    return work();
  } catch {
    return null;
  }
}

function readMe(text: string | null): Me | null {
  const value = attempt(() => JSON.parse(text ?? "null") as Partial<Me> | null);
  // Lo guardado por una versión anterior de la app no trae estos datos: se vuelve a pedir.
  return value && value.id && value.name && Array.isArray(value.roles) && Array.isArray(value.permissions) && value.home
    ? (value as Me)
    : null;
}

function store() {
  attempt(() => {
    const place = shared ? sessionStorage : localStorage;
    const other = shared ? localStorage : sessionStorage;
    other.removeItem(TOKEN);
    other.removeItem(USER);
    if (token) {
      place.setItem(TOKEN, token);
      if (state.me) {
        place.setItem(USER, JSON.stringify(state.me));
      }
    } else {
      place.removeItem(TOKEN);
      place.removeItem(USER);
    }
  });
}

/**
 * Alguien está usando el teléfono compartido. Sin nadie que lo toque, la sesión aguanta 20 minutos,
 * y una hora con una clase o un examen enfrente. La hora queda guardada: también cuenta si se
 * recarga la página o si el teléfono se quedó dormido.
 */
export function stayAwake(busy: boolean) {
  awakeUntil = Date.now() + (busy ? 60 : 20) * MINUTE;
  attempt(() => sessionStorage.setItem(UNTIL, String(awakeUntil)));
}

/** Nadie usó el teléfono compartido en todo ese rato. */
export const isAbandoned = () => shared && Date.now() > awakeUntil;

/** Al abrir la app: recupera la sesión guardada. */
export function startSession() {
  const read = () => {
    const before = state.me?.id;
    const own = attempt(() => localStorage.getItem(TOKEN)) ?? null;
    const onlyHere = own ? null : attempt(() => sessionStorage.getItem(TOKEN)) ?? null;
    shared = Boolean(onlyHere);
    token = own ?? onlyHere;
    awakeUntil = Number(attempt(() => sessionStorage.getItem(UNTIL)));
    if (isAbandoned()) {
      closeSession("idle");
      return;
    }
    const me = token ? readMe(attempt(() => (shared ? sessionStorage : localStorage).getItem(USER)) ?? null) : null;
    if (me?.id !== before) {
      turn += 1;
    }
    set({ status: token ? (me ? "in" : "checking") : "out", me, ended: null, confirmed: false });
  };
  read();
  // Entrar, salir o cambiar de cuenta en otra pestaña se nota en esta.
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || (event.key === TOKEN && event.newValue !== token && !shared)) {
      read();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

export function openSession(session: Session, options: { shared?: boolean } = {}) {
  shared = options.shared ?? false;
  token = session.token;
  turn += 1;
  if (shared) {
    stayAwake(false);
  }
  set({ status: "in", me: session.user, ended: null, confirmed: true });
  store();
}

/** La API manda una sesión nueva al renovarla, al cambiar la contraseña o al cerrar las demás. */
export function keepToken(next: string | null | undefined) {
  if (next && token) {
    token = next;
    store();
  }
}

export function keepMe(me: Me) {
  if (token) {
    set({ status: "in", me, ended: null, confirmed: true });
    store();
  }
}

/** Para que la campana diga lo mismo que la lista de avisos. */
export function keepUnread(count: number) {
  if (state.me && state.me.unreadNotices !== count) {
    set({ ...state, me: { ...state.me, unreadNotices: count } });
    store();
  }
}

/** Sin señal no hay a quién preguntarle: se sigue con lo que se sabía de la persona. */
export function trustSaved() {
  if (state.me && !state.confirmed) {
    set({ ...state, confirmed: true });
  }
}

export function closeSession(reason: SessionState["ended"] = null) {
  const wasShared = shared;
  token = null;
  turn += 1;
  set({ status: "out", me: null, ended: reason, confirmed: false });
  store();
  shared = false;
  attempt(() => sessionStorage.removeItem(UNTIL));
  for (const clean of onEnd) {
    attempt(() => clean(wasShared));
  }
}
