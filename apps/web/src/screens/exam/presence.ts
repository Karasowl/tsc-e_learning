"use client";

/**
 * Lo que pasa alrededor de un examen abierto: salir de la app y volver, el mismo examen en otra
 * pestaña, y la pantalla del teléfono, que se queda encendida.
 */
export function watchPresence({
  key,
  onLeave,
  onReturn,
  onOtherTab
}: {
  /** Dónde guarda el teléfono el avance. */
  key: string;
  onLeave: () => void;
  onReturn: () => void;
  /** Cambió desde otra pestaña. Cierto: ahí lo quitaron, porque ya se entregó. */
  onOtherTab: (gone: boolean) => void;
}): () => void {
  let unloading = false;
  let awake: WakeLockSentinel | undefined;
  const stayAwake = () => {
    navigator.wakeLock?.request("screen").then(
      (lock) => {
        awake = lock;
      },
      () => {} // Con poca batería el teléfono no lo permite.
    );
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      stayAwake();
      onReturn();
    } else if (!unloading) {
      onLeave();
    }
  };
  // Recargar también esconde la página, y eso no es salirse.
  const onHide = () => {
    unloading = true;
  };
  const onShow = () => {
    unloading = false;
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === key) {
      onOtherTab(event.newValue === null);
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onHide);
  window.addEventListener("pageshow", onShow);
  window.addEventListener("storage", onStorage);
  stayAwake();
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", onHide);
    window.removeEventListener("pageshow", onShow);
    window.removeEventListener("storage", onStorage);
    void awake?.release();
  };
}
