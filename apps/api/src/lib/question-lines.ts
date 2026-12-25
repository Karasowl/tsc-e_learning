/**
 * Un renglón de un examen copiado de un documento o de un chat: cómo se limpia y qué es cada
 * uno. Las preguntas se arman en lib/question-import.ts.
 */
import { QUESTION_LIMITS } from "./question-options.js";
import { cutText } from "./text.js";

// ---------------------------------------------------------------------------
// Limpiar
// ---------------------------------------------------------------------------

const DATE = String.raw`\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}`;
const TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?: ?[ap]\.? ?m\.?)?`;
/** "[10:15 a. m., 12/3/2026] Ana: " o "12/03/26, 10:15 - Ana: ", al copiar varios mensajes. */
const CHAT = new RegExp(String.raw`^ ?(?:\[(?:${TIME}, ?${DATE}|${DATE},? ${TIME})\]|${DATE},? ${TIME} -) ?[^:\n]{1,60}: ?`, "gim");
/** Avisos del chat y del formulario, y renglones de puro adorno. */
const NOISE = [
  /^<[^>]*omitid[oa][^>]*>$/i,
  /^(?:imagen|video|audio|sticker|gif|documento) omitid[oa]$/i,
  /^(?:se eliminó|eliminaste) este mensaje\.?$/i,
  /^(?:marca solo un óvalo|selecciona todos los que correspondan)\.?$/i,
  /^[-_=~*.·• ]+$/
];

/** Los renglones vacíos se conservan: separan una pregunta de la otra. */
export function toLines(text: string): string[] {
  const lines = text
    .normalize("NFC")
    .replace(/\r\n?|[\v\f\u2028\u2029]/g, "\n")
    .replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "")
    // De Word las viñetas llegan como una letra o un símbolo suelto y un tabulador.
    .replace(/^[ \t]*[·§Øoüvq\ue000-\uf8ff]\t/gm, "• ")
    // Números de teclado: 1️⃣, 1️⃣0️⃣ y 🔟.
    .replace(/((?:\d\ufe0f?\u20e3)+|🔟)[ .)-]*/gu, (keys) => `${keys.replace(/\D/g, "") || "10"}. `)
    .replace(/\ufe0f/g, "")
    .replace(/[\t\p{Zs}]+/gu, " ")
    .replace(/^ ?#+ /gm, "")
    .replace(/\*{2,}/g, "*")
    // Los huecos se escriben de muchas formas: _ _ _, ____, ......
    .replace(/_(?: ?_)+|\.{5,}|…{2,}/g, "___")
    // Cursivas de WhatsApp.
    .replace(/(^| )_([^_\s](?:[^_\n]*[^_\s])?)_(?=$|[ .,;:?!)])/gm, "$1$2")
    // "V ( ) F (x)" dice lo mismo que "( ) V (x) F".
    .replace(/(?<=^|[ .])(v|verdadero) ?([([] ?x? ?[)\]]) ?(f|falso) ?([([] ?x? ?[)\]])/gim, "$2 $1 $4 $3")
    .replace(CHAT, "\n")
    .split("\n")
    .map((line) => cutText(line.trim(), QUESTION_LIMITS.prompt))
    .map((line) => (NOISE.some((pattern) => pattern.test(line)) ? "" : line));
  // En un documento a doble espacio, un renglón vacío no separa nada.
  const filled = lines.filter(Boolean);
  const doubled = filled.length > 3 && !lines.some((line, index) => line && lines[index + 1]);
  return doubled ? filled : lines;
}

// ---------------------------------------------------------------------------
// Marcas de correcta
// ---------------------------------------------------------------------------

export type Option = {
  label: string;
  /** Trae una marca de correcta: asterisco, palomita, [x], "(correcta)" o negritas. */
  marked: boolean;
};

const CORRECT = String.raw`(?:[ée]sta )?(?:es )?(?:la )?(?:respuesta |opci[óo]n )?correct[ao]`;
const MARK_BEFORE = new RegExp(String.raw`^(?:(?:[*✅✔✓√☑→]|x(?= \(?[a-h][.)])|[[(] ?(?:${CORRECT}|x) ?[\])]) ?)+`, "iu");
const MARK_AFTER = new RegExp(
  String.raw`(?: ?(?:[*✅✔✓√☑←]|<[-=]+|[[(] ?(?:${CORRECT}|x) ?[\])]|(?:[:–—←→]|<?[-=]+>?) ?${CORRECT}))+[.!]?$`,
  "iu"
);

/** Las marcas del final caben en unas cuantas letras. Buscarlas en todo un renglón de 4,000 tarda segundos si viene lleno de ellas. */
const MARKS_MAX = 80;
const dropMarkAfter = (text: string): string => text.slice(0, -MARKS_MAX) + text.slice(-MARKS_MAX).replace(MARK_AFTER, "");

/** Las negritas de una parte no dicen nada. Las de todo el renglón son una marca. */
const unbold = (text: string): string => (/^\*[^*]+\*$/.test(text) ? text : text.replace(/\*([^*]+)\*/g, "$1"));

/** Quita de los dos lados las marcas de correcta y dice si había alguna. */
export function readMarks(text: string): Option {
  const start = unbold(text.replace(/ ?[❌✖✗✘]$/u, ""));
  const label = dropMarkAfter(start.replace(MARK_BEFORE, "")).trim();
  return { label, marked: label !== start.trim() };
}

/** Sin marcas ni negritas. */
export const plain = (text: string): string => readMarks(text).label;

// ---------------------------------------------------------------------------
// Preguntas y opciones
// ---------------------------------------------------------------------------

/** "1.", "1)", "1-", "1.-", "(1)". Ni "10-4", ni "3.5", ni "7:00" son el número de una pregunta. */
const NUMBER = /^\(?(\d{1,3})[°º]?(?: ?(?:\. [-–—](?= )|[.):–—-]{1,3})(?!\d)| (?=¿)) ?(.*)$/;
const NAMED_NUMBER = /^(?:pregunta|reactivo|p) ?(?:no\.|n[úu]m\.|n?[°º#])? ?(\d{1,3})(?!\d) ?[.):–—-]* ?(.*)$/i;

/** El número de la pregunta, aunque venga en negritas, y lo que sigue. Null si no trae. */
export function readNumber(line: string): { number: number; rest: string } | null {
  const text = line.replace(/^\* ?/, "");
  const [, digits, rest = ""] = NAMED_NUMBER.exec(text) ?? NUMBER.exec(text) ?? [];
  return digits ? { number: Number(digits), rest } : null;
}

export const LETTER = /^[([]?([a-h]) ?(?:\. [-–—](?= )|[.):–—\]-]{1,3}) ?(?=\S)/i;
export const BULLET = /^(?:[•●○◦▪▫■▸►‣⁃∙·➢➤]|[-–—+](?= ?[^\d -])) ?/;
/** Casilla vacía o tache: también es una opción, y no es la correcta. */
const UNMARKED = /^(?:\[ ?\]|\( ?\)|[☐⬜□❌✖✗✘]) ?/u;

/** Una opción, o null si el renglón no empieza con letra, viñeta ni casilla. */
export function readOption(line: string): Option | null {
  const body = line.replace(BULLET, "").replace(/^\*([^*]+)\*(?=.)/, "$1");
  const unmarked = body.replace(MARK_BEFORE, "");
  const label = unmarked.replace(UNMARKED, "").replace(BULLET, "").replace(LETTER, "");
  const box = /^[([] ?x ?[)\]]/i.test(body);
  if (label === unmarked && !box && !BULLET.test(line)) {
    return null;
  }
  const inner = readMarks(label);
  return { label: inner.label.replace(/[;,]$/, ""), marked: inner.marked || unmarked !== body };
}

const INNER_LETTER = /(?<=[ ?.:;])(?:[*✅✔✓√☑] ?)?[([]?([a-h]) ?(?:\.-?|\)\.?-?) ?(?=\S)/giu;
const INNER_BOX = /(?<= )(?:[([] ?x? ?[)\]]|[☐☑]) ?(?=[^ ()[\]])/giu;

/** Separa las opciones escritas de corrido: "¿Qué haces? a) Avisar b) Correr". */
export function splitOptions(line: string): string[] {
  const bullet = BULLET.exec(line)?.[0] ?? "";
  const body = line.slice(bullet.length);
  const first = LETTER.exec(plain(body))?.[1]?.toLowerCase();
  let letter = first ? first.charCodeAt(0) + 1 : "a".charCodeAt(0);
  const cuts: number[] = [];
  for (const match of body.matchAll(INNER_LETTER)) {
    if (match[1]!.toLowerCase().charCodeAt(0) === letter) {
      cuts.push(match.index);
      letter += 1;
    }
  }
  if (cuts.length === 0) {
    cuts.push(...[...body.matchAll(INNER_BOX)].map((match) => match.index));
  }
  // Una suelta puede ser otra cosa: "a las 7 a. m.".
  return cuts.length + (readOption(line) ? 1 : 0) < 2
    ? [line]
    : [0, ...cuts].map((start, index) => (index === 0 ? bullet : "") + body.slice(start, cuts[index]).trim());
}

// ---------------------------------------------------------------------------
// Respuestas, temas y títulos
// ---------------------------------------------------------------------------

const ANSWER_WORDS =
  "(?:la )?(?:respuestas?|resp|rpta|rta|r|correctas?|opci[óo]n correcta|inciso correcto|soluci[óo]n|clave)(?: (?:correctas?|es|son|la|el|inciso|opci[óo]n))*";
const ANSWER = new RegExp(String.raw`^${ANSWER_WORDS}(?:\.? ?[:=]|\.| ?[-–—)](?= )) ?[-–—]? ?(.*)$`, "i");
const ANSWER_LETTER = new RegExp(String.raw`^${ANSWER_WORDS} (\(?[a-h]\)?)\.?$`, "i");
/** Lo que dice un renglón "Respuesta: ...". Vacío si la respuesta viene en el que sigue. */
export const readAnswer = (text: string): string | undefined => (ANSWER.exec(text) ?? ANSWER_LETTER.exec(text))?.[1];

/** En el mismo renglón: "El guardia puede irse. R: Falso". */
export const INLINE_ANSWER = /[ (]+(?:r|resp|respuesta(?: correcta)?|correcta) ?[:=] ?([^()]+)\)?$/i;
export const BARE_ANSWER = /^\(?(?:[a-hv]|verdadero|falso)\)?\.?$/i;
export const TOPIC = /^tema(?: \d{1,2})? ?[:.–—-] ?(.+)$/i;
export const EXPLANATION = /^(?:explicaci[óo]n|retroalimentaci[óo]n|justificaci[óo]n) ?[:.–—-] ?(.*)$/i;
export const HEADING =
  /^(?:(?:instrucciones?\b|(?:secci[óo]n|parte|bloque|unidad|m[óo]dulo|tema) (?:\d|[ivx]+\b)|nombre ?:|fecha ?:)[^¿?]*|(?:opci[óo]n m[úu]ltiple|verdadero (?:o|y) falso) ?[.:]?)$/i;
export const KEY_TITLE = /^(?:clave|respuestas|soluciones|hoja de respuestas)(?: (?:de )?(?:respuestas|correctas))* ?:?$/i;

const KEY_ENTRY = /(\d{1,3}) ?[.):=–—-]* ?\(?(verdadero|falso|[a-hv])\)?(?![\p{L}\d])/giu;
/** Renglón de una clave de respuestas: "1. b", "2) F" o "1-a, 2-c, 3-b". Vacío si dice algo más. */
export function readKey(text: string): Array<{ number: number; answer: string }> {
  const rest = text.replace(KEY_ENTRY, "").replace(/[ ,;.|/y-]/g, "");
  return rest ? [] : [...text.matchAll(KEY_ENTRY)].map((entry) => ({ number: Number(entry[1]), answer: entry[2]! }));
}

const BOTH_TRUTHS = String.raw`[¿([]? ?(?:v|verdadero) ?[)\]]? ?(?:[/,-]|o|y)? ?[([]? ?(?:f|falso) ?[?)\]]?`;
/** Pide escoger entre verdadero y falso, sin decir cuál es: "(V/F)". */
export const TRUTH_CUE = new RegExp(String.raw`^${BOTH_TRUTHS} ?[:.–—-]? (?=\S)|(?:^| )${BOTH_TRUTHS}\.?$`, "i");
/** "(V) El guardia...", "El guardia... (F)" o "El guardia... . Falso". */
export const TRUTH_ASIDE =
  /^[([] ?(verdadero|falso|v|f) ?[)\]] ?| ?[([] ?(verdadero|falso|v|f) ?[)\]]\.?$|(?<=[.:;?!]) (verdadero|falso|v|f)\.?$/i;
export const TRUTH = /^(?:es )?(verdadero|cierto|falso|v|f)(?: ?[.,;:(–—-]+ ?| (?=porque\b)|$)(.*)$/i;
/** "b, porque el supervisor es quien decide": la respuesta y su explicación. */
export const BECAUSE = /^(.+?)[ ,.;:(]+((?:porque|ya que|debido a)\b.*?)\)?$/i;
/** Lugar para contestar a mano en un examen impreso. */
export const WRITING_SPACE = /^(?:\( ?\)|\[ ?\]|_{3}(?= ?¿)) ?| ?(?:\( ?\)|\[ ?\]|(?<=\?) ?_{3})$/g;

export const asks = (text: string): boolean => /[¿?]|_{3}/.test(text);
/** Se entiende sola como pregunta, aunque no traiga número. */
export const isWhole = (text: string): boolean => asks(text) || TRUTH_ASIDE.test(text) || INLINE_ANSWER.test(text);
