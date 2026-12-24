/** Archivos que se descargan: cómo se llaman. */

/**
 * Encabezado para descargar con ese nombre. Lleva el nombre con acentos y otro sin ellos
 * para los programas viejos. Quita lo que Windows no acepta en un archivo.
 */
export function attachment(name: string): string {
  const dot = name.lastIndexOf(".");
  const clean = (text: string) => text.replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").trim();
  // Se corta por letras completas: un emoji partido a la mitad no se puede escribir.
  const base = [...clean(name.slice(0, dot))].slice(0, 120).join("").trim();
  const full = `${base || "archivo"}${name.slice(dot)}`;
  const plain = full.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^\x20-\x7e]/g, "_");
  const encoded = encodeURIComponent(full).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`;
}
