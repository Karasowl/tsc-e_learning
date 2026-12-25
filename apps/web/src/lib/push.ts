"use client";

/** Avisos en el teléfono, aunque la app esté cerrada. */
import { api, ApiProblem } from "./api";
import { isIos } from "./install";
import { isSharedPhone } from "./session";
import { createStore } from "@/ui/store";
import { workerReady } from "./worker";

/**
 * on           encendidos en este teléfono
 * off          se pueden encender
 * blocked      la persona los negó: se arregla en los ajustes del teléfono
 * install      iPhone: primero hay que instalar la app
 * shared       teléfono compartido: aquí no, le llegarían a otra persona
 * unavailable  este navegador no puede, o TSC todavía no los configura
 */
export type PushState = "checking" | "on" | "off" | "blocked" | "install" | "shared" | "unavailable";

const store = createStore<PushState>("checking");
export const usePush = store.use;

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function subscription() {
  return (await workerReady()).pushManager.getSubscription();
}

const send = (current: PushSubscription) => {
  const { endpoint, keys } = current.toJSON();
  return api.post("/push/subscriptions", { endpoint, keys });
};

/** Al entrar: comprueba cómo están y vuelve a registrar este teléfono a nombre de quien entró. */
export async function checkPush() {
  if (isSharedPhone()) {
    // Aquí no suenan los de nadie, tampoco los de quien lo tenía como suyo.
    store.set("shared");
    await disablePush();
    return;
  }
  if (!supported() || process.env.NODE_ENV !== "production") {
    store.set(isIos() && !window.matchMedia("(display-mode: standalone)").matches ? "install" : "unavailable");
    return;
  }
  if (Notification.permission === "denied") {
    store.set("blocked");
    return;
  }
  try {
    const current = await subscription();
    if (current && Notification.permission === "granted") {
      await send(current);
      store.set("on");
      return;
    }
    const { key } = await api.get<{ key: string | null }>("/push/key");
    store.set(key ? "off" : "unavailable");
  } catch {
    // Sin señal: se queda como estaba y se comprueba la próxima vez.
    store.set(Notification.permission === "granted" ? "on" : "off");
  }
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const text = atob(key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "="));
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0));
}

/** Pide permiso y los enciende. Tiene que salir de un toque de la persona. */
export async function enablePush(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== "granted") {
    store.set(Notification.permission === "denied" ? "blocked" : "off");
    return store.get();
  }
  const { key } = await api.get<{ key: string | null }>("/push/key");
  if (!key) {
    store.set("unavailable");
    throw new ApiProblem("TSC todavía no enciende los avisos al teléfono.", -1);
  }
  const { pushManager } = await workerReady();
  const old = await pushManager.getSubscription();
  // Con otra clave no se puede reusar: se quita y se hace de nuevo.
  await old?.unsubscribe().catch(() => {});
  await send(await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  store.set("on");
  return "on";
}

/** Apaga los de este teléfono. También al salir, para que no le lleguen a quien entre después. */
export async function disablePush() {
  if (!supported() || process.env.NODE_ENV !== "production") {
    return;
  }
  const current = await subscription().catch(() => null);
  if (current) {
    await api.delete("/push/subscriptions", { endpoint: current.endpoint }).catch(() => {});
    await current.unsubscribe().catch(() => {});
  }
  store.set(isSharedPhone() ? "shared" : "off");
}
