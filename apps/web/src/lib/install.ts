"use client";

/** Poner la app en la pantalla de inicio del teléfono. */
import { createStore } from "@/ui/store";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

/**
 * installed  ya está instalada y abierta como app
 * ready      el navegador deja instalarla con un botón
 * ios        iPhone o iPad: se hace a mano desde Compartir
 * inside     se abrió dentro de otra app (WhatsApp, Facebook): hay que pasarse al navegador
 * manual     otro navegador: desde su menú
 */
export type InstallState = "installed" | "ready" | "ios" | "inside" | "manual";

const prompt = createStore<InstallEvent | null>(null);
const installed = createStore(false);

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const isIos = () =>
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

const isInsideAnotherApp = () => /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|; wv\)|GSA\//.test(navigator.userAgent);

export function startInstall() {
  installed.set(isStandalone());
  const onPrompt = (event: Event) => {
    event.preventDefault();
    prompt.set(event as InstallEvent);
  };
  const onInstalled = () => {
    prompt.set(null);
    installed.set(true);
  };
  window.addEventListener("beforeinstallprompt", onPrompt);
  window.addEventListener("appinstalled", onInstalled);
  return () => {
    window.removeEventListener("beforeinstallprompt", onPrompt);
    window.removeEventListener("appinstalled", onInstalled);
  };
}

export function useInstall(): { state: InstallState; install: () => Promise<boolean> } {
  const event = prompt.use();
  const done = installed.use();
  const state: InstallState = done ? "installed" : event ? "ready" : isInsideAnotherApp() ? "inside" : isIos() ? "ios" : "manual";
  return {
    state,
    install: async () => {
      if (!event) {
        return false;
      }
      await event.prompt();
      const { outcome } = await event.userChoice;
      // El navegador solo deja preguntar una vez con cada permiso.
      prompt.set(null);
      return outcome === "accepted";
    }
  };
}
