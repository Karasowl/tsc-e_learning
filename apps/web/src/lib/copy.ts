import { toast } from "@/ui/toast";

/** Copia un texto y lo avisa. Falso si el navegador no dejó. */
export async function copyText(text: string, said = "Copiado"): Promise<boolean> {
  const ok = await navigator.clipboard?.writeText(text).then(
    () => true,
    () => false
  );
  if (ok || copyOldWay(text)) {
    toast.ok(said);
    return true;
  }
  toast.error("No se pudo copiar. Mantén presionado el texto para copiarlo.");
  return false;
}

/** Dentro de otras apps (WhatsApp, Facebook) el portapapeles nuevo suele estar cerrado. */
function copyOldWay(text: string): boolean {
  const box = document.createElement("textarea");
  box.value = text;
  box.readOnly = true;
  box.style.cssText = "position:fixed;top:0;opacity:0";
  // Con una ventana abierta, lo que queda fuera de ella no se puede escoger.
  (document.querySelector("dialog[open]") ?? document.body).append(box);
  box.select();
  const ok = document.execCommand("copy");
  box.remove();
  return ok;
}
