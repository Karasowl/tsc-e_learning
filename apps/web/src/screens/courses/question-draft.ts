/**
 * Una pregunta mientras se escribe. Cada renglón lleva su propia llave y su propia marca de
 * correcta: quitar uno nunca mueve cuál era la buena.
 */
import type { QuestionEditor, QuestionInput, QuestionOptionInput, QuestionType } from "@/lib/contract";

export type Line = { key: string; id: string | null; label: string; match: string; correct: boolean };
export type QuestionDraft = {
  type: QuestionType;
  prompt: string;
  /** Opciones, respuestas, parejas o pasos. En completar la frase, uno por espacio. */
  lines: Line[];
  topic: string;
  /** Vacío vale 1. */
  points: number | null;
  explanation: string;
  description: string;
  image: { id: string; url: string | null } | null;
};

/** Cuántos espacios por llenar trae una frase. */
export const gapsIn = (prompt: string) => prompt.match(/_{3,}/g)?.length ?? 0;
/** Las formas de escribir una respuesta: "radio / radiotransmisor". */
export const waysToSay = (text: string) =>
  text
    .split(/\s+\/\s+|\|/)
    .map((way) => way.trim())
    .filter(Boolean);

export const isChoice = (type: QuestionType) => type === "SINGLE_CHOICE" || type === "MULTIPLE_CHOICE";
export const letterOf = (index: number) => String.fromCharCode(65 + index);

/** Los renglones que hacen falta para que la pregunta se pueda contestar. */
export const LINES_MIN: Record<QuestionType, number> = {
  SINGLE_CHOICE: 2,
  MULTIPLE_CHOICE: 2,
  TRUE_FALSE: 2,
  FILL_IN_THE_BLANK: 1,
  SHORT_TEXT: 1,
  MATCHING: 2,
  ORDERING: 3
};
export const LINES_MAX = 60;

let lastKey = 0;
export const newLine = (label = "", rest: Partial<Omit<Line, "key" | "label">> = {}): Line => ({
  key: `r${++lastKey}`,
  id: null,
  match: "",
  correct: false,
  ...rest,
  label
});

/** Con renglones en blanco para empezar a escribir. Los que sobren no se guardan. */
function padded(type: QuestionType, lines: Line[]): Line[] {
  if (type === "TRUE_FALSE") {
    return ["Verdadero", "Falso"].map((label, index) => lines[index] ?? newLine(label));
  }
  const start = isChoice(type) || type === "MATCHING" ? 3 : LINES_MIN[type];
  return [...lines, ...Array.from({ length: Math.max(0, start - lines.length) }, () => newLine())];
}

export const blankDraft = (type: QuestionType, topic: string): QuestionDraft => ({
  type,
  prompt: "",
  lines: padded(type, []),
  topic,
  points: 1,
  explanation: "",
  description: "",
  image: null
});

export function draftOf({ type, prompt, options, topic, points, explanation, description, imageAssetId, imageUrl }: QuestionEditor): QuestionDraft {
  const oneGap = type === "FILL_IN_THE_BLANK" && gapsIn(prompt) < 2;
  const lines = oneGap
    ? [newLine(options.map((option) => option.label).join(" / "))]
    : options.map((option) => newLine(option.label, { id: option.id, match: option.match ?? "", correct: option.correct }));
  return {
    type,
    prompt,
    // Una que ya estaba no enseña renglones de más.
    lines: lines.length < LINES_MIN[type] ? padded(type, lines) : lines,
    topic: topic ?? "",
    points,
    explanation: explanation ?? "",
    description: description ?? "",
    image: imageAssetId ? { id: imageAssetId, url: imageUrl } : null
  };
}

/** Conserva lo escrito que todavía sirve. Cuál es la correcta nunca se adivina. */
export function changeType(draft: QuestionDraft, type: QuestionType): QuestionDraft {
  if (type === draft.type) {
    return draft;
  }
  const from = draft.type;
  const written = from === "TRUE_FALSE" ? [] : draft.lines.filter((line) => line.label.trim());
  // De varias opciones, solo la correcta es una respuesta que se acepta.
  const accepted = isChoice(from) ? written.filter((line) => line.correct) : written;
  let lines = written;
  if (type === "TRUE_FALSE") {
    lines = [];
  } else if (type === "SHORT_TEXT") {
    lines = accepted;
  } else if (type === "FILL_IN_THE_BLANK") {
    lines = gapsIn(draft.prompt) < 2 && accepted.length > 0 ? [newLine(accepted.map((line) => line.label.trim()).join(" / "))] : accepted;
  } else if (isChoice(type) && (!isChoice(from) || (type === "SINGLE_CHOICE" && written.filter((line) => line.correct).length > 1))) {
    lines = written.map((line) => ({ ...line, correct: false }));
  }
  return { ...draft, type, lines: padded(type, lines) };
}

/** Al poner o quitar un espacio en medio de la frase, los demás se quedan con su respuesta. */
export function changePrompt(draft: QuestionDraft, prompt: string): QuestionDraft {
  const had = Math.max(1, gapsIn(draft.prompt));
  const has = Math.max(1, gapsIn(prompt));
  if (draft.type !== "FILL_IN_THE_BLANK" || had === has) {
    return { ...draft, prompt };
  }
  let same = 0;
  while (same < prompt.length && prompt[same] === draft.prompt[same]) {
    same += 1;
  }
  const lines = [...draft.lines, ...Array.from({ length: Math.max(0, had - draft.lines.length) }, () => newLine())];
  lines.splice(gapsIn(prompt.slice(0, same)), Math.max(0, had - has), ...Array.from({ length: Math.max(0, has - had) }, () => newLine()));
  return { ...draft, prompt, lines };
}

/** Pone un espacio donde está el cursor. Si hay una palabra escogida, esa es la respuesta. */
export function insertGap(draft: QuestionDraft, from: number, to: number): { draft: QuestionDraft; caret: number } {
  const before = draft.prompt.slice(0, from);
  const word = draft.prompt.slice(from, to).trim();
  const after = draft.prompt.slice(to);
  const start = `${before}${/(^|[\s¿¡("])$/.test(before) ? "" : " "}___`;
  const next = changePrompt(draft, `${start}${/^($|[\s.,:;?!)"])/.test(after) ? "" : " "}${after}`);
  const index = gapsIn(before);
  return {
    draft: word ? { ...next, lines: next.lines.map((line, at) => (at === index ? { ...line, label: word } : line)) } : next,
    caret: start.length
  };
}

function optionsOf({ type, prompt, lines }: QuestionDraft): QuestionOptionInput[] {
  const kept = ({ id, label }: Line) => ({ ...(id ? { id } : {}), label: label.trim() });
  switch (type) {
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE":
      return lines.filter((line) => line.label.trim() || line.correct).map((line) => ({ ...kept(line), correct: line.correct }));
    case "TRUE_FALSE":
      return lines.map((line) => ({ ...kept(line), correct: line.correct }));
    case "MATCHING":
      return lines.filter((line) => line.label.trim() || line.match.trim()).map((line) => ({ ...kept(line), match: line.match.trim() }));
    case "SHORT_TEXT":
    case "ORDERING":
      return lines.filter((line) => line.label.trim()).map(kept);
    case "FILL_IN_THE_BLANK": {
      const gaps = gapsIn(prompt);
      return gaps > 1
        ? Array.from({ length: gaps }, (_, index) => ({ label: lines[index]?.label.trim() ?? "" }))
        : waysToSay(lines[0]?.label ?? "").map((label) => ({ label }));
    }
  }
}

/** Como se manda. Los renglones en blanco no cuentan. */
export const toInput = (draft: QuestionDraft): QuestionInput => ({
  type: draft.type,
  prompt: draft.prompt.trim(),
  options: optionsOf(draft),
  topic: draft.topic.trim() || null,
  points: draft.points ?? 1,
  explanation: draft.explanation.trim() || null,
  description: draft.description.trim() || null,
  imageAssetId: draft.image?.id ?? null
});

/** Solo lo que de verdad cambió. Un renglón en blanco de más no es un cambio. */
export function changesIn(before: QuestionDraft, now: QuestionDraft): Partial<QuestionInput> {
  const old = Object.entries(toInput(before));
  return Object.fromEntries(Object.entries(toInput(now)).filter(([, value], index) => JSON.stringify(value) !== JSON.stringify(old[index]?.[1])));
}

/** No tiene nada que se pueda perder. Escoger el tipo o el tema no es escribir. */
export const isBlank = (draft: QuestionDraft) => {
  const { type, prompt, options, explanation, description, imageAssetId } = toInput(draft);
  const answered = type === "TRUE_FALSE" ? options.some((option) => option.correct) : options.some((option) => option.label);
  return !prompt && !answered && !explanation && !description && !imageAssetId;
};
