/**
 * El texto de una constancia: qué dice cuando el curso no tiene plantilla propia, qué
 * variables se pueden escribir en una y cómo se llenan. No toca la base ni dibuja.
 */
import type { TemplateBody } from "../contract.js";
import { normalizeText } from "./search.js";
import { listText } from "./text.js";

/** Afirma solo lo que la plataforma sabe: que la persona terminó la capacitación. */
export const DEFAULT_TEMPLATE: TemplateBody = {
  title: "Constancia de capacitación",
  legend: "Por haber concluido satisfactoriamente la capacitación interna",
  backgroundAssetId: null
};

const VARIABLES = ["persona", "curso", "horas", "fecha", "folio", "calificacion"] as const;
/** Null: la constancia no trae ese dato, por ejemplo un curso sin examen. */
export type TemplateValues = Record<(typeof VARIABLES)[number], string | null>;

const PLACEHOLDER = /\{\{([^{}]*)\}\}/g;
const ACCEPTED = listText(VARIABLES.map((name) => `{{${name}}}`));

/** "{{ Calificación }}" y "{{calificacion}}" son la misma. */
const variable = (written: string) => VARIABLES.find((name) => name === normalizeText(written));

/** Nombres que usaba la versión anterior de las plantillas. */
const OLD_NAMES = { courseTitle: "curso", studentName: "persona", issuedAt: "fecha" } as const;

/** Lee un diseño guardado. Lo que falta se toma de la plantilla de costumbre. */
export function readTemplate(value: unknown): TemplateBody {
  const record = (value && typeof value === "object" ? value : {}) as { [Key in keyof TemplateBody]?: unknown };
  const text = (stored: unknown, fallback: string) =>
    typeof stored === "string" && stored.trim()
      ? stored.trim().replace(PLACEHOLDER, (whole, name: string) => {
          const current = OLD_NAMES[name.trim() as keyof typeof OLD_NAMES];
          return current ? `{{${current}}}` : whole;
        })
      : fallback;
  return {
    title: text(record.title, DEFAULT_TEMPLATE.title),
    legend: text(record.legend, DEFAULT_TEMPLATE.legend),
    backgroundAssetId: typeof record.backgroundAssetId === "string" ? record.backgroundAssetId : null
  };
}

/** Qué hay que corregir en el título o la leyenda. Null si se puede usar. */
export function templateProblem(text: string): string | null {
  const unknown = [...text.matchAll(PLACEHOLDER)].filter((match) => !variable(match[1]!)).map((match) => match[0]);
  if (unknown.length > 0) {
    return `No existe ${listText([...new Set(unknown)], 3)}. Puedes usar ${ACCEPTED}.`;
  }
  if (/[{}]/.test(text.replace(PLACEHOLDER, ""))) {
    return `Cada variable lleva dos llaves de cada lado. Puedes usar ${ACCEPTED}.`;
  }
  if (/\bDC\W{0,3}3\b/i.test(text)) {
    return "Esta es una constancia interna de TSC y no puede llamarse DC-3.";
  }
  return null;
}

// Una frase empieza en una coma, un paréntesis, después de un punto, o en "con", "y" o "durante".
const PHRASE_START = /(?=[,;(])|(?<=[.)])(?=\s)|(?=\s(?:con|y|durante)\s)/i;

/**
 * Pone los datos en el texto. Si la constancia no trae alguno se va la frase que lo
 * menciona, para no dejar un hueco en el papel.
 */
export function fillTemplate(text: string, values: TemplateValues): string {
  const valueOf = (written: string) => {
    const name = variable(written);
    return name ? values[name] : null;
  };
  const complete = (phrase: string) => [...phrase.matchAll(PLACEHOLDER)].every((match) => valueOf(match[1]!) !== null);
  return (
    text
      // El dato ya dice "8 horas": que "{{horas}} horas" no lo repita.
      .replace(/(\{\{\s*horas\s*\}\})\s+horas?\b/gi, "$1")
      .split("\n")
      .map((line) => {
        const phrases = line.split(PHRASE_START);
        const kept = phrases.filter(complete);
        return kept.length === phrases.length ? line : tidy(kept.join(""), line);
      })
      .join("\n")
      .replace(PLACEHOLDER, (_whole, name: string) => valueOf(name) ?? "")
      .trim()
  );
}

/** Deja bien escrito un renglón al que se le quitaron frases. */
function tidy(text: string, original: string): string {
  const clean = text.replace(/^[\s,;.]+/, "").trim();
  const closed = clean && original.trimEnd().endsWith(".") && !clean.endsWith(".") ? `${clean}.` : clean;
  return closed.charAt(0).toLocaleUpperCase("es") + closed.slice(1);
}
