/** Qué cambió en un registro, dicho para la bitácora con el valor de antes y el nuevo. */
import { sentence } from "./text.js";

export type Change = { label: string; before: string | null; after: string | null };

/** Los cambios de verdad: lo que se guardó igual no aparece. */
export function changed(items: Change[]): Change[] {
  return items.filter((item) => item.before !== item.after);
}

/** "Celular: antes 5511112222, ahora 5533334444. Correo: antes vacío, ahora ana@ejemplo.com." */
export function changesText(changes: Change[]): string {
  return changes
    .map(({ label, before, after }) => sentence(`${label}: antes ${before ?? "vacío"}, ahora ${after ?? "vacío"}`))
    .join(" ");
}
