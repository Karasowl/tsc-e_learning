"use client";

import { useMemo } from "react";
import DOMPurify from "dompurify";
import { API_URL } from "@/lib/api";
import { cx } from "./cx";
import styles from "./rich-text.module.css";

const VIDEO_HOSTS = ["www.youtube.com", "www.youtube-nocookie.com", "player.vimeo.com", "drive.google.com"];

/**
 * La API ya entrega el texto revisado. Aquí se revisa otra vez, porque también pasa por aquí
 * lo que se pega en el editor antes de llegar a ella.
 */
export function cleanHtml(html: string): string {
  const box = document.createElement("div");
  box.append(
    DOMPurify.sanitize(html, {
      RETURN_DOM_FRAGMENT: true,
      ADD_TAGS: ["iframe"],
      ADD_ATTR: ["allow", "allowfullscreen", "referrerpolicy", "loading", "target"],
      FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "svg", "math"],
      FORBID_ATTR: ["style", "class", "id"],
      ALLOW_DATA_ATTR: false
    }) ?? ""
  );
  for (const frame of box.querySelectorAll("iframe")) {
    if (!VIDEO_HOSTS.includes(hostOf(frame.src))) {
      frame.remove();
    }
  }
  for (const image of box.querySelectorAll("img, video, source")) {
    const source = image.getAttribute("src") ?? "";
    if (source.startsWith("/assets/")) {
      image.setAttribute("src", API_URL + source);
    }
  }
  return box.innerHTML;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/** Lo mismo, listo para leerse: las tablas anchas se recorren sin mover la pantalla. */
function readable(html: string): string {
  const box = document.createElement("div");
  // La alineación escogida en el editor sí se conserva: es lo único de estilo que la API guarda.
  const aligned = html.replace(/<(p|h[1-6])([^>]*?)\sstyle="text-align:\s*(center|right);?"/gi, '<$1$2 align="$3"');
  box.innerHTML = cleanHtml(aligned);
  for (const table of box.querySelectorAll("table")) {
    const scroll = document.createElement("div");
    scroll.className = styles.scroll ?? "";
    scroll.tabIndex = 0;
    table.replaceWith(scroll);
    scroll.append(table);
  }
  return box.innerHTML;
}

/** Texto con formato escrito por TSC: una clase, unas consignas, un aviso. */
export function RichText({ html, compact }: { html: string | null | undefined; compact?: boolean }) {
  const ready = useMemo(() => (html ? readable(html) : ""), [html]);
  return ready ? <div className={cx(styles.text, compact && styles.compact)} dangerouslySetInnerHTML={{ __html: ready }} /> : null;
}

/** Solo las palabras, para leerlas en voz alta o hacer un resumen. */
export function plainText(html: string | null | undefined): string {
  if (!html) {
    return "";
  }
  const box = new DOMParser().parseFromString(html.replace(/<\/(p|li|h[1-6]|tr|blockquote)>/gi, ". </$1>").replace(/<br\s*\/?>/gi, ". "), "text/html");
  return (box.body.textContent ?? "").replace(/\s+/g, " ").replace(/([.:;,!?])\s*\./g, "$1").trim();
}
