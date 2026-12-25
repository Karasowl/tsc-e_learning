/**
 * Las opciones de una pregunta como las necesita cada tipo. No lee la base.
 *
 * Quita lo que sobra, para que cambiar de tipo no deje basura y un renglón en blanco no
 * impida guardar. Lo que falta se queda como está: de eso avisa `questionProblem`.
 */
import type { QuestionType } from "../contract.js";
import { countGaps } from "./grading.js";
import { normalizeText } from "./search.js";

/** Lo más largo que puede ser cada parte de una pregunta. */
export const QUESTION_LIMITS = { prompt: 4000, label: 1000, options: 60, note: 4000, topic: 120 };

/** Como llega de la pantalla y como se le entrega. */
type ShownOption = { id?: string; label: string; correct?: boolean; match?: string | null };

export type CleanOption = {
  /** Null: es nueva. */
  id: string | null;
  label: string;
  gapMatch: string | null;
  isCorrect: boolean;
};

const isChoice = (type: QuestionType | null) => type === "SINGLE_CHOICE" || type === "MULTIPLE_CHOICE";
const isWritten = (option: CleanOption) => option.label !== "";
const accepted = (options: CleanOption[]) => options.map((option) => ({ ...option, isCorrect: true }));

/** `before`: el tipo que tenía hasta ahora. Null si es nueva. */
export function cleanOptions(
  question: { type: QuestionType; prompt: string },
  before: QuestionType | null,
  input: ShownOption[]
): CleanOption[] {
  const { type, prompt } = question;
  // Entre única y múltiple las opciones son las mismas. En lo demás, reusar una le pondría
  // a lo que alguien contestó ayer el texto de otra cosa.
  const sameOptions = before === type || (isChoice(before) && isChoice(type));
  const options = input.map((option): CleanOption => ({
    id: (sameOptions && option.id) || null,
    label: option.label.trim(),
    gapMatch: type === "MATCHING" ? option.match?.trim() || null : null,
    isCorrect: option.correct === true
  }));

  switch (type) {
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE":
      // Una marcada como correcta y en blanco se guarda: quitarla callaría que falta algo.
      return options.filter((option) => isWritten(option) || option.isCorrect);
    case "TRUE_FALSE":
      return trueAndFalse(options);
    case "MATCHING":
      return accepted(options.filter((option) => isWritten(option) || option.gapMatch !== null));
    case "ORDERING":
      return accepted(options.filter(isWritten));
    case "SHORT_TEXT":
    case "FILL_IN_THE_BLANK": {
      const gaps = type === "FILL_IN_THE_BLANK" ? countGaps(prompt) : 0;
      if (gaps > 1) {
        return accepted(onePerGap(options, gaps));
      }
      const written = options.filter(isWritten);
      // Venía de escoger entre varias: solo la correcta es una respuesta que se acepta.
      const marked = isChoice(before) ? written.filter((option) => option.isCorrect) : [];
      return accepted(marked.length > 0 ? marked : written);
    }
  }
}

const TRUE_WORDS = /^(v|verdadero|verdad|cierto|true|si)$/;
const FALSE_WORDS = /^(f|falso|false|no)$/;

/** Siempre las dos y en ese orden. Las reconoce por su texto y, si no se entiende, por su lugar. */
function trueAndFalse(options: CleanOption[]): CleanOption[] {
  const yes = options.find((option) => TRUE_WORDS.test(normalizeText(option.label)));
  const no = options.find((option) => option !== yes && FALSE_WORDS.test(normalizeText(option.label)));
  const rest = options.filter((option) => option !== yes && option !== no);
  const blank: CleanOption = { id: null, label: "", gapMatch: null, isCorrect: false };
  return [
    { ...(yes ?? rest.shift() ?? blank), label: "Verdadero" },
    { ...(no ?? rest.shift() ?? blank), label: "Falso" }
  ];
}

/** Va una por hueco y en orden: un hueco sin respuesta conserva su lugar y solo se quita lo que sobra. */
function onePerGap(options: CleanOption[], gaps: number): CleanOption[] {
  const result = [...options];
  while (result.length > gaps) {
    const blank = result.map(isWritten).lastIndexOf(false);
    if (blank < 0) {
      break;
    }
    result.splice(blank, 1);
  }
  return result;
}
