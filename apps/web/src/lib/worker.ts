"use client";

/** La app instalada: abre sin señal, avisa cuando hay versión nueva y abre lo que dice un aviso. */
import { useEffect } from "react";
import { createStore } from "@/ui/store";
import { navigate } from "./router";

const update = createStore<ServiceWorker | null>(null);

/** Hay una versión nueva ya descargada, lista para usarse. */
export const useUpdateReady = () => update.use() !== null;

/** Pone la versión nueva. La página se vuelve a cargar una sola vez. */
export const applyUpdate = () => update.get()?.postMessage("ACTUALIZAR");

/** El aviso que se tocó en el teléfono. Espera aquí a que se sepa quién entró, para marcarlo leído. */
const opened = createStore<string | null>(null);
export function useOpenedNotice(read: (id: string) => void) {
  const id = opened.use();
  useEffect(() => {
    if (id) {
      opened.set(null);
      read(id);
    }
  }, [id]);
}

/** Con la app cerrada, el aviso que se tocó llega en la dirección. Va antes de que arranquen las direcciones. */
export function readOpenedNotice() {
  const [, id] = /^#aviso=([\w-]+)$/.exec(location.hash) ?? [];
  if (id) {
    opened.set(id);
    history.replaceState(history.state, "", location.pathname + location.search);
  }
}

const onNotice = new Set<() => void>();
const onRenew = new Set<() => void>();
export function whenNoticeArrives(work: () => void) {
  onNotice.add(work);
  return () => {
    onNotice.delete(work);
  };
}
export function whenPushExpires(work: () => void) {
  onRenew.add(work);
  return () => {
    onRenew.delete(work);
  };
}

export const workerReady = () => ("serviceWorker" in navigator ? navigator.serviceWorker.ready : Promise.reject(new Error("Sin service worker")));

export function startWorker() {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) {
    return () => {};
  }
  const { serviceWorker } = navigator;
  const hadOne = Boolean(serviceWorker.controller);
  let installed = hadOne;
  let reloading = false;
  const onChange = () => {
    // La primera vez que se instala no hay nada que recargar. Las siguientes sí, aunque la app siga
    // abierta desde ese día.
    if (installed && !reloading) {
      reloading = true;
      location.reload();
    }
    installed = true;
  };
  const onMessage = (event: MessageEvent<{ type: string; href?: string; reads?: string }>) => {
    if (event.data.type === "ABRIR" && event.data.href?.startsWith("/")) {
      opened.set(event.data.reads || null);
      void navigate(event.data.href);
    } else if (event.data.type === "AVISO") {
      onNotice.forEach((work) => work());
    } else if (event.data.type === "RENOVAR_AVISOS") {
      onRenew.forEach((work) => work());
    }
  };
  serviceWorker.addEventListener("controllerchange", onChange);
  serviceWorker.addEventListener("message", onMessage);

  let stopped = false;
  let look = () => {};
  void serviceWorker
    .register("/sw.js", { scope: "/", updateViaCache: "none" })
    .then((registration) => {
      if (stopped) {
        return;
      }
      if (registration.waiting && hadOne) {
        // Quedó lista desde la última vez y la persona apenas va abriendo: se pone de una vez.
        registration.waiting.postMessage("ACTUALIZAR");
        return;
      }
      registration.addEventListener("updatefound", () => {
        const next = registration.installing;
        next?.addEventListener("statechange", () => {
          if (next.state === "installed" && serviceWorker.controller) {
            update.set(next);
          }
        });
      });
      let last = Date.now();
      look = () => {
        if (document.visibilityState === "visible" && Date.now() - last > 30 * 60_000) {
          last = Date.now();
          void registration.update().catch(() => {});
        }
      };
      document.addEventListener("visibilitychange", look);
    })
    .catch((error: unknown) => console.warn("La app no quedó lista para usarse sin señal", error));
  return () => {
    stopped = true;
    serviceWorker.removeEventListener("controllerchange", onChange);
    serviceWorker.removeEventListener("message", onMessage);
    document.removeEventListener("visibilitychange", look);
  };
}
