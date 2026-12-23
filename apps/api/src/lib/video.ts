/**
 * Videos de una clase. Entiende los enlaces como los copia la gente (cortos, directos,
 * con minuto de inicio, el código para incrustar) y dice cómo se reproducen, o null si
 * no se pueden mostrar dentro de la app.
 */
import type { VideoSource } from "../contract.js";
import { assetUrl, type AssetLink } from "./asset-urls.js";

/** Para decirle a quien arma la clase qué se puede pegar. */
export const VIDEO_HELP = "Pega un enlace de YouTube, Vimeo o Google Drive, o sube el video desde tu equipo.";

export function parseVideo(input: string | null | undefined): VideoSource | null {
  const text = (input ?? "").trim();
  // Lo que llega puede ser el código completo para incrustar.
  const address = /<iframe\b[^>]*\bsrc=["']([^"']+)["']/i.exec(text)?.[1] ?? text;
  if (!address || /\s/.test(address)) {
    return null;
  }
  if (/^[\w-]{11}$/.test(address)) {
    return youtube(address);
  }
  let url: URL;
  try {
    url = new URL(address.startsWith("//") ? `https:${address}` : /^https?:\/\//i.test(address) ? address : `https://${address}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "youtu.be") {
    return youtube(parts[0], url);
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    return youtube(["embed", "shorts", "live", "v"].includes(parts[0] ?? "") ? parts[1] : url.searchParams.get("v"), url);
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const at = parts.findIndex((part) => /^\d{6,}$/.test(part));
    if (at < 0) {
      return null;
    }
    // Los no listados llevan una clave después del número.
    const key = url.searchParams.get("h") ?? (/^[0-9a-f]{8,}$/i.test(parts[at + 1] ?? "") ? parts[at + 1] : null);
    return { provider: "VIMEO", embedUrl: `https://player.vimeo.com/video/${parts[at]}${key ? `?h=${key}` : ""}` };
  }
  if (host === "drive.google.com") {
    const id = parts[0] === "file" && parts[1] === "d" ? parts[2] : url.searchParams.get("id");
    return id && /^[\w-]{10,}$/.test(id) ? { provider: "EMBED", embedUrl: `https://drive.google.com/file/d/${id}/preview` } : null;
  }
  const file = /\.(mp4|m4v|webm|mov)$/i.exec(url.pathname)?.[1]?.toLowerCase();
  return file && url.protocol === "https:"
    ? { provider: "FILE", url: url.toString(), mimeType: file === "webm" ? "video/webm" : "video/mp4" }
    : null;
}

function youtube(id: string | null | undefined, url?: URL): VideoSource | null {
  if (!id || !/^[\w-]{11}$/.test(id)) {
    return null;
  }
  const start = seconds(url?.searchParams.get("t") ?? url?.searchParams.get("start"));
  return {
    provider: "YOUTUBE",
    embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1${start ? `&start=${start}` : ""}`
  };
}

/** "90", "90s" o "1m30s". */
function seconds(value: string | null | undefined): number {
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(value ?? "");
  return match ? Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0) : 0;
}

export type LessonVideoData = {
  videoUrl: string | null;
  videoEmbed: string | null;
  videoAsset: (AssetLink & { mimeType: string | null }) | null;
};

/** Cómo se reproduce el video de una clase. El archivo subido manda sobre el enlace. */
export function lessonVideo(lesson: LessonVideoData): VideoSource | null {
  if (lesson.videoAsset) {
    return { provider: "FILE", url: assetUrl(lesson.videoAsset), mimeType: lesson.videoAsset.mimeType };
  }
  return parseVideo(lesson.videoEmbed) ?? parseVideo(lesson.videoUrl);
}
