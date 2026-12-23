/**
 * Qué es un archivo en realidad. Se decide por sus primeros bytes y no por lo que diga
 * el navegador: así nadie sube una página con código haciéndola pasar por una foto.
 */
import path from "node:path";

export type FileKind = "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT";
export type FileType = { kind: FileKind; mimeType: string };

/** Cómo se le dice a la persona qué puede subir. */
export const KIND_HELP: Record<FileKind, string> = {
  IMAGE: "una imagen JPG, PNG, WebP o GIF",
  VIDEO: "un video MP4, MOV o WebM",
  AUDIO: "un audio MP3, M4A, OGG o WAV",
  DOCUMENT: "un documento PDF, Word, Excel, PowerPoint, ZIP, CSV o de texto"
};

const OFFICE = "application/vnd.openxmlformats-officedocument";

/** Archivos que por dentro son un ZIP o un documento viejo de Office: se distinguen por su terminación. */
const ZIP_BASED: Record<string, string> = {
  ".docx": `${OFFICE}.wordprocessingml.document`,
  ".xlsx": `${OFFICE}.spreadsheetml.sheet`,
  ".pptx": `${OFFICE}.presentationml.presentation`,
  ".zip": "application/zip"
};
const OLD_OFFICE: Record<string, string> = {
  ".doc": "application/msword",
  ".xls": "application/vnd.ms-excel",
  ".ppt": "application/vnd.ms-powerpoint"
};

/** null si no es de los que se aceptan. */
export function detectFileType(head: Buffer, fileName: string): FileType | null {
  const extension = path.extname(fileName).toLowerCase();
  const ascii = (start: number, end: number) => head.toString("latin1", start, end);

  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return { kind: "IMAGE", mimeType: "image/jpeg" };
  }
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { kind: "IMAGE", mimeType: "image/png" };
  }
  if (/^GIF8[79]a$/.test(ascii(0, 6))) {
    return { kind: "IMAGE", mimeType: "image/gif" };
  }
  if (ascii(0, 4) === "RIFF") {
    const format = ascii(8, 12);
    if (format === "WEBP") {
      return { kind: "IMAGE", mimeType: "image/webp" };
    }
    return format === "WAVE" ? { kind: "AUDIO", mimeType: "audio/wav" } : null;
  }
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (/^(heic|heix|heim|heis|hevc|mif1|msf1|avif)$/.test(brand)) {
      return null;
    }
    // Los .mov de iPhone se reproducen igual que un mp4 si se anuncian como tal.
    return brand.startsWith("M4A") ? { kind: "AUDIO", mimeType: "audio/mp4" } : { kind: "VIDEO", mimeType: "video/mp4" };
  }
  if (head.readUInt32BE?.(0) === 0x1a45dfa3 && head.byteLength > 4) {
    return ascii(0, 64).includes("webm") ? { kind: "VIDEO", mimeType: "video/webm" } : null;
  }
  if (ascii(0, 3) === "ID3" || (head[0] === 0xff && [0xfb, 0xf3, 0xf2].includes(head[1] ?? 0))) {
    return { kind: "AUDIO", mimeType: "audio/mpeg" };
  }
  if (ascii(0, 4) === "OggS") {
    return { kind: "AUDIO", mimeType: "audio/ogg" };
  }
  if (ascii(0, 1024).includes("%PDF-")) {
    return { kind: "DOCUMENT", mimeType: "application/pdf" };
  }
  if (ascii(0, 4) === "PK\u0003\u0004" || ascii(0, 4) === "PK\u0005\u0006") {
    const mimeType = ZIP_BASED[extension];
    return mimeType ? { kind: "DOCUMENT", mimeType } : null;
  }
  if (head.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) {
    const mimeType = OLD_OFFICE[extension];
    return mimeType ? { kind: "DOCUMENT", mimeType } : null;
  }
  if ((extension === ".txt" || extension === ".csv") && head.byteLength > 0 && !head.includes(0)) {
    return { kind: "DOCUMENT", mimeType: extension === ".csv" ? "text/csv" : "text/plain" };
  }
  return null;
}

/** Foto de iPhone sin convertir: los navegadores no la muestran. */
export function isHeic(head: Buffer): boolean {
  return head.toString("latin1", 4, 8) === "ftyp" && /^(hei|hev|mif1|msf1)/.test(head.toString("latin1", 8, 12));
}

/** Lo que parece por su nombre, para rechazar un archivo grande antes de recibirlo. */
export function kindByName(fileName: string): FileKind | null {
  const extension = path.extname(fileName).toLowerCase();
  if ([".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(extension)) {
    return "IMAGE";
  }
  if ([".mp4", ".m4v", ".mov", ".webm"].includes(extension)) {
    return "VIDEO";
  }
  if ([".mp3", ".m4a", ".ogg", ".wav"].includes(extension)) {
    return "AUDIO";
  }
  return extension === ".pdf" || extension === ".txt" || extension === ".csv" || extension in ZIP_BASED || extension in OLD_OFFICE
    ? "DOCUMENT"
    : null;
}

/** Estos se pueden abrir dentro del navegador. Los demás siempre se descargan. */
export function opensInBrowser(mimeType: string): boolean {
  return /^(image\/(jpeg|png|gif|webp)|video\/|audio\/|application\/pdf$)/.test(mimeType);
}
