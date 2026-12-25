"use client";

/** Tema y tamaño de letra. Se guardan en el teléfono y se ponen antes de pintar (app/layout.tsx). */
import { createStore } from "@/ui/store";

export type Theme = "dark" | "light";
export type TextSize = "normal" | "large" | "xlarge";

type Look = { theme: Theme; text: TextSize };

const root = () => document.documentElement;

function current(): Look {
  if (typeof document === "undefined") {
    return { theme: "dark", text: "normal" };
  }
  const { theme, text } = root().dataset;
  return { theme: theme === "light" ? "light" : "dark", text: text === "large" || text === "xlarge" ? text : "normal" };
}

const store = createStore<Look>({ theme: "dark", text: "normal" });

export const useLook = store.use;

/** El color de la barra del teléfono va con el tema. */
function paintBar() {
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", getComputedStyle(root()).getPropertyValue("--bg-sunken").trim());
}

export function startLook() {
  store.set(current());
  paintBar();
}

export function setLook(patch: Partial<Look>) {
  const next = { ...store.get(), ...patch };
  const apply = (key: "theme" | "text", value: string, usual: string) => {
    if (value === usual) {
      delete root().dataset[key];
    } else {
      root().dataset[key] = value;
    }
    try {
      localStorage.setItem(key === "theme" ? "tsc_theme" : "tsc_text", value);
    } catch {
      // Sin permiso para guardar: dura mientras la app esté abierta.
    }
  };
  apply("theme", next.theme, "dark");
  apply("text", next.text, "normal");
  store.set(next);
  paintBar();
}
