"use client";

/**
 * Si hay conexión de verdad. `navigator.onLine` solo dice si el teléfono está pegado a una
 * red, y en una caseta puede haber red sin datos: por eso también cuenta cómo salió la
 * última petición.
 */
import { useSyncExternalStore } from "react";

let online = true;
const listeners = new Set<() => void>();
const onReturn = new Set<() => void>();

function set(next: boolean) {
  if (online === next) {
    return;
  }
  online = next;
  for (const listener of listeners) {
    listener();
  }
  if (next) {
    for (const work of onReturn) {
      work();
    }
  }
}

export const connectionLost = () => set(false);
export const connectionWorks = () => set(true);
export const isOnline = () => online;

/** Corre cuando vuelve la señal: mandar lo que quedó pendiente, refrescar lo que se ve. */
export function whenBackOnline(work: () => void) {
  onReturn.add(work);
  return () => {
    onReturn.delete(work);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    isOnline,
    () => true
  );
}

/** Mientras no hay señal pregunta de vez en cuando con `probe`, que no lanza y dice si hubo respuesta. */
export function watchConnection(probe: () => Promise<boolean>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = async () => {
    clearTimeout(timer);
    if (online || document.visibilityState === "hidden") {
      return;
    }
    if (await probe()) {
      connectionWorks();
    } else {
      timer = setTimeout(check, 8000);
    }
  };
  const lost = () => {
    connectionLost();
    timer = setTimeout(check, 8000);
  };
  if (!navigator.onLine) {
    lost();
  }
  const start = () => {
    if (!online) {
      clearTimeout(timer);
      timer = setTimeout(check, 4000);
    }
  };
  listeners.add(start);
  window.addEventListener("offline", lost);
  window.addEventListener("online", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    clearTimeout(timer);
    listeners.delete(start);
    window.removeEventListener("offline", lost);
    window.removeEventListener("online", check);
    document.removeEventListener("visibilitychange", check);
  };
}
