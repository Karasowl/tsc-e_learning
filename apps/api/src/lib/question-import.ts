/**
 * Entiende preguntas copiadas de un documento o de un chat, como las escribe la gente: con
 * número o sin él, con opciones por letra, viñeta o renglón suelto, y con la correcta marcada
 * de muchas formas. No lee la base.
 *
 * Va renglón por renglón. Lo que no reconoce lo pega a lo que venía antes y lo que falte lo
 * dice `problem`: aquí nunca se inventa una respuesta.
 */
import type { BulkQuestions, QuestionInput, QuestionType } from "../contract.js";
import { countGaps, gapAlternatives } from "./grading.js";
import {
  BARE_ANSWER,
  BECAUSE,
  BULLET,
  EXPLANATION,
  HEADING,
  INLINE_ANSWER,
  KEY_TITLE,
  LETTER,
  TOPIC,
  TRUTH,
  TRUTH_ASIDE,
  TRUTH_CUE,
  WRITING_SPACE,
  asks,
  isWhole,
  plain,
  readAnswer,
  readKey,
  readMarks,
  readNumber,
  readOption,
  splitOptions,
  toLines,
  type Option
} from "./question-lines.js";
import { QUESTION_LIMITS } from "./question-options.js";
import { inputProblem } from "./quiz-questions.js";
import { normalizeText } from "./search.js";
import { cutText } from "./text.js";

type Draft = {
  number: number | null;
  prompt: string;
  options: Option[];
  /** Renglones sueltos después de la pregunta: opciones sin letra o el resto de ella. */
  loose: string[];
  answer: string | null;
  explanation: string | null;
  topic: string | null;
};

export function readQuestions(text: string): BulkQuestions["questions"] {
  return readDrafts(toLines(text))
    .filter(isQuestion)
    .map((draft) => {
      const question = toQuestion(draft);
      return { ...question, problem: inputProblem(question) };
    });
}

// ---------------------------------------------------------------------------
// Repartir los renglones entre las preguntas
// ---------------------------------------------------------------------------

/** Lo que ya no cabe se pierde al guardar, así que no se sigue juntando. */
const joined = (before: string, text: string, max: number): string => (before.length > max ? before : `${before} ${text}`.trim());

function readDrafts(lines: string[]): Draft[] {
  const drafts: Draft[] = [];
  const numbered = lines.some(readNumber);
  /** Vale para todas las que siguen, si el primer tema viene antes de la primera pregunta. */
  let heading: string | null = null;
  let last: "prompt" | "option" | "answer" | "answerAhead" | "explanation" = "prompt";
  let inKey = false;

  /** Un renglón puede traer también sus opciones y su respuesta. */
  const split = (line: string) => {
    const answer = INLINE_ANSWER.exec(line)?.[1]?.trim() ?? null;
    const [first = "", ...others] = splitOptions(answer ? line.replace(INLINE_ANSWER, "") : line);
    return { first, others: others.flatMap((part) => readOption(part) ?? []), answer };
  };
  const start = (number: number | null, line: string) => {
    const { first, others, answer } = split(line);
    const prompt = plain(first.replace(BULLET, ""));
    drafts.push({ number, prompt, options: others, loose: [], answer, explanation: null, topic: heading });
    last = answer ? "answer" : others.length > 0 ? "option" : "prompt";
  };
  /** Falso si no hay ninguna con ese número. */
  const answerByNumber = (number: number, answer: string): boolean => {
    const same = drafts.filter((draft) => draft.number === number);
    const target = same.find((draft) => draft.answer === null) ?? same[0];
    if (target) {
      target.answer ??= answer;
    }
    return target !== undefined;
  };

  const read = (line: string, separated: boolean): void => {
    const draft = drafts.at(-1);
    const text = plain(line);

    const topic = TOPIC.exec(text)?.[1];
    if (topic) {
      if (draft && heading === null) {
        draft.topic = topic;
      } else {
        heading = topic;
      }
      return;
    }
    if (draft && KEY_TITLE.test(text)) {
      inKey = true;
      return;
    }
    const explanation = EXPLANATION.exec(text)?.[1];
    if (draft && explanation !== undefined) {
      draft.explanation = explanation;
      last = "explanation";
      return;
    }
    const answer = readAnswer(text);
    const key = readKey(answer ?? text);
    if (key.length > (inKey ? 0 : 1)) {
      key.forEach((entry) => answerByNumber(entry.number, entry.answer));
      return;
    }
    if (draft && answer !== undefined) {
      draft.answer = [draft.answer, answer.replace(/^_+$/, "")].filter(Boolean).join(" / ") || null;
      last = answer ? "answer" : "answerAhead";
      return;
    }

    const counted = readNumber(line);
    if (counted) {
      const { number, rest } = counted;
      if ((inKey || BARE_ANSWER.test(rest)) && answerByNumber(number, plain(rest))) {
        return;
      }
      // Una opción sin letra puede decir "911: emergencias", y no es la pregunta 911.
      if (!draft || last !== "prompt" || number === 1 || asks(rest) || Math.abs(number - (draft.number ?? 0)) <= 5) {
        inKey = false;
        start(number, rest);
        return;
      }
    }
    if (HEADING.test(text)) {
      return;
    }
    if (!draft) {
      // Antes de la primera con número solo hay títulos e instrucciones.
      if (!numbered) {
        start(null, line);
      }
      return;
    }
    if (last === "answerAhead") {
      draft.answer = plain(line.replace(BULLET, ""));
      last = "answer";
      return;
    }

    const { first, others, answer: inline } = split(line);
    const option = readOption(first);
    // Con viñeta y con signos puede ser la pregunta que sigue, si esta ya tiene sus opciones.
    const isNext = () =>
      BULLET.test(line) &&
      asks(text) &&
      (draft.answer !== null || (draft.options.length > 1 && !draft.options.some(({ label }) => asks(label))));
    if (option && !isNext()) {
      if (draft.loose.some((item) => readMarks(item).marked)) {
        // "✅ Avisar" y luego "❌ Correr": la primera también era una opción.
        draft.options.push(...draft.loose.map(readMarks));
        draft.loose = [];
      }
      draft.options.push(option, ...others);
      draft.answer ??= inline;
      last = "option";
      return;
    }
    readLoose(draft, line, separated);
  };

  /** Un renglón que no dice qué es. O sigue lo de antes, o es una pregunta sin número. */
  const readLoose = (draft: Draft, line: string, separated: boolean): void => {
    const { label: text, marked } = readMarks(line);
    if (last === "prompt" && !TRUTH_ASIDE.test(draft.prompt)) {
      const before = [draft.prompt, ...draft.loose].join(" ").trim();
      if (before && !isWhole(text)) {
        if (separated && !numbered && draft.loose.length > 1) {
          start(null, line);
        } else if (draft.loose.length < QUESTION_LIMITS.options) {
          draft.loose.push(line);
        }
      } else if (draft.loose.length > (numbered ? 1 : 0) && asks(draft.prompt)) {
        start(null, line);
      } else {
        // Sigue la misma pregunta. Sin números, lo de antes puede ser solo un título, y tan
        // largo que no cabe es el texto del que salieron las preguntas.
        const together = `${before} ${line}`.trim();
        const belongs = (numbered || /[.,:;]$/.test(before)) && together.length <= QUESTION_LIMITS.prompt;
        drafts.pop();
        start(draft.number, belongs ? together : line);
      }
    } else if (last === "option" && marked) {
      draft.options.push({ label: text, marked });
    } else if (asks(text) || (!numbered && (separated || last === "answer" || isWhole(text) || !/^\p{Ll}/u.test(text)))) {
      start(null, line);
    } else if (!separated && last === "option") {
      const option = draft.options.at(-1)!;
      option.label = joined(option.label, text, QUESTION_LIMITS.label);
    } else if (!separated && last === "explanation") {
      draft.explanation = joined(draft.explanation ?? "", text, QUESTION_LIMITS.note);
    }
  };

  let separated = false;
  for (const line of lines) {
    if (line) {
      read(line, separated);
    }
    separated = !line;
  }
  return drafts;
}

/** Los títulos y los avisos también caen como preguntas sin número. */
const isQuestion = (draft: Draft): boolean =>
  draft.options.length > 0 || (draft.prompt !== "" && (draft.number !== null || draft.answer !== null || isWhole(draft.prompt)));

// ---------------------------------------------------------------------------
// Decidir de qué tipo es cada una
// ---------------------------------------------------------------------------

const keyOf = (text: string): string => normalizeText(text).replace(/[ .;]+$/, "");
const clip = (text: string, max: number): string => cutText(text.replace(/ +/g, " ").trim(), max);

/** Lo que rodea a la letra: "inciso b", "la a y la c". */
const FILLER = ["la", "las", "el", "los", "es", "son", "y", "inciso", "incisos", "opcion", "opciones", "letra", "letras"];

/** Lugar de las opciones que nombra la respuesta, por su letra o por su texto. */
function namedOptions(answer: string, options: Option[]): number[] {
  const byLetter = (letter: string) => letter.toLowerCase().charCodeAt(0) - "a".charCodeAt(0);
  const byText = (text: string) => options.findIndex((option) => keyOf(option.label) === keyOf(text));
  const known = (places: number[]) => (places.every((place) => options[place]) ? places : []);

  const whole = byText(answer);
  if (whole >= 0) {
    return [whole];
  }
  const words = normalizeText(answer).split(/[^\p{L}\d]+/u).filter((word) => word && !FILLER.includes(word));
  if (words.every((word) => /^[a-h]$/.test(word))) {
    return known(words.map(byLetter));
  }
  const letter = LETTER.exec(answer)?.[1];
  return letter ? known([byLetter(letter)]) : known(answer.split(/ ?[,;/] ?| y /).filter(Boolean).map(byText));
}

/** Una respuesta por hueco, si la forma en que las separaron da justo las que hacen falta. */
function gapAnswers(answer: string, gaps: number): string[] {
  for (const separator of [/;/, /,| y /, /,/, / \/ /, / y /, / - /]) {
    const parts = answer.split(separator).map((part) => part.trim()).filter(Boolean);
    if (parts.length === gaps) {
      return parts;
    }
  }
  return [answer];
}

function toQuestion(draft: Draft): QuestionInput {
  const loose = draft.loose.map(readMarks);
  const areOptions =
    draft.options.length === 0 &&
    loose.length > 1 &&
    (/[?:]$/.test(draft.prompt) || loose.some((option) => option.marked) || namedOptions(draft.answer ?? "", loose).length > 0);
  const options = areOptions ? loose : draft.options;
  const text = [draft.prompt, ...(areOptions ? [] : loose.map((line) => line.label))].join(" ").replace(WRITING_SPACE, "");

  const aside = options.length === 0 && draft.answer === null ? TRUTH_ASIDE.exec(text)?.slice(1).find(Boolean) : undefined;
  const written = draft.answer ?? aside ?? "";
  const [, answer = written, reason] = BECAUSE.exec(written) ?? [];
  const question = (type: QuestionType, prompt: string, choices: Array<{ label: string; correct: boolean }>, why = reason) => ({
    type,
    prompt: clip(prompt, QUESTION_LIMITS.prompt),
    options: choices.slice(0, QUESTION_LIMITS.options).map((option) => ({ ...option, label: clip(option.label, QUESTION_LIMITS.label) })),
    topic: draft.topic && clip(draft.topic, QUESTION_LIMITS.topic),
    explanation: clip(draft.explanation ?? why ?? "", QUESTION_LIMITS.note) || null
  });

  const named = namedOptions(answer, options);
  const choices = options.map(({ label, marked }, index) => ({ label, correct: named.length > 0 ? named.includes(index) : marked }));
  const truth = TRUTH.exec(answer);
  const truthOptions = options.length > 0 && options.length < 3 && options.every((option) => TRUTH.test(option.label));
  if (truthOptions || (options.length === 0 && (truth || TRUTH_CUE.test(text)))) {
    const right = truth?.[1] ?? choices.find((option) => option.correct)?.label ?? "";
    return question(
      "TRUE_FALSE",
      text.replace(TRUTH_CUE, "").replace(TRUTH_ASIDE, "").replace(/^_{3} ?| ?_{3}$/g, ""),
      [
        { label: "Verdadero", correct: /^(?:es )?[vc]/i.test(right) },
        { label: "Falso", correct: /^(?:es )?f/i.test(right) }
      ],
      reason ?? truth?.[2]
    );
  }
  if (options.length > 0) {
    return question(choices.filter((option) => option.correct).length > 1 ? "MULTIPLE_CHOICE" : "SINGLE_CHOICE", text, choices);
  }
  const gaps = countGaps(text);
  const accepted = gaps > 1 ? gapAnswers(answer, gaps) : gapAlternatives(answer);
  return question(gaps > 0 ? "FILL_IN_THE_BLANK" : "SHORT_TEXT", text, accepted.map((label) => ({ label, correct: true })));
}
