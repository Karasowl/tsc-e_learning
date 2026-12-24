/** Campos de formulario que se repiten entre rutas y cómo se anota lo que cambió en ellos. */
import { z } from "zod";
import { changed, changesText } from "./changes.js";
import { HttpError } from "./http.js";
import { excerpt } from "./rich-text.js";

/**
 * Texto que se puede dejar vacío: "" y los espacios quedan en null. Con `.exactOptional()`,
 * lo que no se mandó ni siquiera aparece, así que al guardar no se toca lo que había.
 */
export const blankToNull = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => value || null);

/** 409 en un campo: ya hay otro igual. */
export function duplicate(field: string, message: string) {
  return new HttpError(409, message, { code: "DUPLICATE", fields: { [field]: message } });
}

type Values<Key extends string> = Record<Key, string | null>;

/** Lo que cambió, para la bitácora, con los textos largos recortados. Vacío si no cambió nada. */
export function fieldChanges<Key extends string>(
  fields: ReadonlyArray<readonly [Key, string]>,
  before: Values<NoInfer<Key>>,
  after: Values<NoInfer<Key>>
): string {
  const changes = changed(fields.map(([key, label]) => ({ label, before: before[key], after: after[key] })));
  const short = (value: string | null) => value && excerpt(value, 80);
  return changesText(changes.map(({ label, ...item }) => ({ label, before: short(item.before), after: short(item.after) })));
}
