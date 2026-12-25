/**
 * Textos con formato: las clases, la descripción de un curso, los avisos.
 *
 * Se limpian al guardar y otra vez al entregar. Así, aunque alguien logre guardar código
 * dentro de una clase, nunca llega a la pantalla de otra persona.
 */
import sanitizeHtml, { type IOptions } from "sanitize-html";
import { getConfig } from "./config.js";
import { cutText } from "./text.js";

const VIDEO_HOSTS = ["www.youtube.com", "youtube.com", "www.youtube-nocookie.com", "player.vimeo.com", "drive.google.com"];

const OPTIONS: IOptions = {
  allowedTags: [
    "p", "br", "div", "span", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "b", "em", "i", "u", "s", "mark", "small",
    "sub", "sup", "ul", "ol", "li", "blockquote", "hr", "a", "img", "figure", "figcaption", "pre", "code",
    "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td", "iframe", "video", "audio", "source"
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    img: ["src", "alt", "title", "width", "height", "loading"],
    iframe: ["src", "title", "width", "height", "allow", "allowfullscreen", "loading", "referrerpolicy"],
    video: ["src", "controls", "poster"],
    audio: ["src", "controls"],
    source: ["src", "type"],
    ol: ["start"],
    th: ["colspan", "rowspan", "scope"],
    td: ["colspan", "rowspan"],
    p: ["style"],
    h1: ["style"],
    h2: ["style"],
    h3: ["style"],
    h4: ["style"]
  },
  // Colores y tamaños pegados desde Word harían ilegible la clase en fondo oscuro.
  allowedStyles: { "*": { "text-align": [/^(left|center|right)$/] } },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesByTag: { img: ["http", "https", "data"] },
  allowProtocolRelative: false,
  allowedIframeHostnames: VIDEO_HOSTS,
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...(attribs.href ? { href: attribs.href } : {}), target: "_blank", rel: "noopener noreferrer" }
    }),
    img: (tagName, attribs) => ({ tagName, attribs: { ...attribs, loading: "lazy" } }),
    // YouTube no reproduce si la página no le dice de dónde viene.
    iframe: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, loading: "lazy", referrerpolicy: "strict-origin-when-cross-origin", allowfullscreen: "" }
    })
  },
  // Un marco sin dirección permitida se queda vacío: mejor quitarlo.
  exclusiveFilter: (frame) => frame.tag === "iframe" && !frame.attribs.src
};

const OWN_FILE = /(\ssrc=")(?:https?:\/\/[^/"]+)?(\/assets\/[A-Za-z0-9_-]+\/file)(?:\?[^"]*)?"/g;

/** Para guardar: solo lo permitido, y las imágenes propias con dirección relativa. */
export function cleanHtml(html: string | null | undefined): string | null {
  const text = html?.trim();
  if (!text) {
    return null;
  }
  const clean = sanitizeHtml(looksLikeHtml(text) ? text : paragraphs(text), OPTIONS)
    .replace(OWN_FILE, '$1$2"')
    .trim();
  return isEmptyHtml(clean) ? null : clean;
}

/** Para entregar: lo mismo, con las imágenes propias en su dirección completa. */
export function renderHtml(html: string | null | undefined): string | null {
  return cleanHtml(html)?.replace(OWN_FILE, `$1${getConfig().apiPublicUrl.replace(/\/+$/, "")}$2"`) ?? null;
}

/** Archivos propios que usa un texto, para saber cuáles ya no hacen falta. */
export function assetIdsIn(html: string | null | undefined): string[] {
  return [...new Set([...(html ?? "").matchAll(/\/assets\/([A-Za-z0-9_-]+)\/file/g)].map((match) => match[1]!))];
}

/** Sin texto, imagen ni video. */
export function isEmptyHtml(html: string | null | undefined): boolean {
  return !html || (!/<(img|iframe|video|audio|hr)\b/i.test(html) && plainText(html) === "");
}

/** Solo las palabras, para resúmenes, búsquedas y mensajes. */
export function plainText(html: string | null | undefined): string {
  if (!html) {
    return "";
  }
  const spaced = html.replace(/<(\/?(p|div|li|h[1-6]|tr|td|th|blockquote|figcaption)|br|hr)\b[^<>]*>/gi, " $&");
  return decodeEntities(sanitizeHtml(spaced, { allowedTags: [], allowedAttributes: {} }))
    .replace(/\s+/g, " ")
    .trim();
}

/** Lo que se escribe sin formato, como una pregunta. Lo importado a veces trae etiquetas, y se verían. */
export const withoutTags = (text: string): string => (looksLikeHtml(text) ? plainText(text) : text);

/** Recorta sin partir palabras. */
export function excerpt(html: string | null | undefined, max = 160): string {
  const text = plainText(html);
  if (text.length <= max) {
    return text;
  }
  return `${cutText(text, Math.max(text.lastIndexOf(" ", max - 2), max / 2)).trimEnd()}…`;
}

/** Sin saltar otro "<": con miles de etiquetas a medio abrir, buscar el cierre de cada una hasta el final del texto traba la API. */
function looksLikeHtml(text: string): boolean {
  return /<\/?[a-z][^<>]*>/i.test(text);
}

/** Texto escrito sin formato: cada renglón en blanco separa un párrafo. */
function paragraphs(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((block) => `<p>${escapeHtml(block.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

export function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function decodeEntities(text: string): string {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&nbsp;", " ")
    .replaceAll(" ", " ")
    .replaceAll("&amp;", "&");
}
