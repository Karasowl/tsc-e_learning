/**
 * Calificación automática. No lee la base: recibe las preguntas y lo que contestó la
 * persona, y regresa cuáles acertó y con cuánto.
 *
 * Una pregunta vale todo o nada. Quien no contesta, la tiene mal.
 */
export type GradingQuestionType =
  | "SINGLE_CHOICE"
  | "MULTIPLE_CHOICE"
  | "TRUE_FALSE"
  | "FILL_IN_THE_BLANK"
  | "SHORT_TEXT"
  | "OPEN_ENDED"
  | "MATCHING"
  | "ORDERING";

export type GradingOption = {
  id: string;
  label: string;
  value: string;
  gapMatch: string | null;
  isCorrect: boolean;
  position: number;
};

export type SubmittedMatch = {
  optionId: string;
  value: string;
};

export type GradingQuestion = {
  id: string;
  type: GradingQuestionType;
  points: number;
  options: GradingOption[];
  /** FILL_IN_THE_BLANK: huecos del enunciado (ver countGaps). */
  gaps?: number;
};

export type SubmittedAnswer = {
  questionId: string;
  selectedOptionIds?: string[] | undefined;
  text?: string | undefined;
  /** Una respuesta por hueco, cuando el enunciado trae varios. */
  texts?: string[] | undefined;
  matches?: SubmittedMatch[] | undefined;
};

export type QuestionGrade = {
  questionId: string;
  selectedOptionIds: string[];
  text: string | null;
  texts: string[];
  matches: SubmittedMatch[];
  isCorrect: boolean;
  score: number;
};

export type QuizGrade = {
  totalQuestions: number;
  totalAnsweredQuestions: number;
  totalMarks: number;
  earnedMarks: number;
  scorePercent: number;
  results: QuestionGrade[];
};

export function gradeQuizSubmission(
  questions: GradingQuestion[],
  submittedAnswers: SubmittedAnswer[]
): QuizGrade {
  const answersByQuestion = new Map(submittedAnswers.map((answer) => [answer.questionId, answer]));
  const results = questions.map((question): QuestionGrade => {
    const answer = answersByQuestion.get(question.id);
    const selectedOptionIds = uniqueStrings(answer?.selectedOptionIds ?? []);
    const text = normalizeNullableText(answer?.text);
    const texts = (answer?.texts ?? []).map((value) => value.trim());
    const matches = (answer?.matches ?? []).filter((match) => match.optionId && match.value);
    const isCorrect = isQuestionCorrect(question, { selectedOptionIds, text, texts, matches });

    return {
      questionId: question.id,
      selectedOptionIds,
      text,
      texts,
      matches,
      isCorrect,
      score: isCorrect ? question.points : 0
    };
  });

  // Las preguntas abiertas no se pueden calificar solas y ya no se usan. Una heredada no
  // debe bajarle la calificación a quien contestó bien todo lo demás.
  const totalMarks = round2(
    questions
      .filter((question) => question.type !== "OPEN_ENDED")
      .reduce((sum, question) => sum + question.points, 0)
  );
  const earnedMarks = round2(results.reduce((sum, result) => sum + result.score, 0));

  return {
    totalQuestions: questions.length,
    totalAnsweredQuestions: results.filter(isAnswered).length,
    totalMarks,
    earnedMarks,
    scorePercent: totalMarks > 0 ? round2((earnedMarks / totalMarks) * 100) : 0,
    results
  };
}

/** Contestó algo, bien o mal. */
export function isAnswered(answer: Pick<QuestionGrade, "selectedOptionIds" | "text" | "texts" | "matches">): boolean {
  return (
    answer.selectedOptionIds.length > 0 || answer.text !== null || answer.texts.some(Boolean) || answer.matches.length > 0
  );
}

/** Huecos de un enunciado: cada ___ es uno. */
export function countGaps(prompt: string): number {
  return prompt.match(/_{3,}/g)?.length ?? 0;
}

/** Formas válidas de escribir lo que va en un hueco: "rojo / colorado". */
export function gapAlternatives(label: string): string[] {
  return label
    .split(/\s+\/\s+|\|/)
    .map((value) => value.trim())
    .filter(Boolean);
}

type GivenAnswer = Pick<QuestionGrade, "selectedOptionIds" | "text" | "texts" | "matches">;

function isQuestionCorrect(question: GradingQuestion, given: GivenAnswer): boolean {
  switch (question.type) {
    case "MULTIPLE_CHOICE": {
      const correct = correctOptionIds(question);
      return correct.length > 0 && sameSet(given.selectedOptionIds, correct);
    }
    case "SINGLE_CHOICE":
    case "TRUE_FALSE":
      return given.selectedOptionIds.length === 1 && correctOptionIds(question).includes(given.selectedOptionIds[0]!);
    case "FILL_IN_THE_BLANK":
      return (question.gaps ?? 0) > 1 ? areGapsCorrect(question, given.texts) : isTextAccepted(question, given.text ?? given.texts[0]);
    case "SHORT_TEXT":
      return isTextAccepted(question, given.text);
    case "ORDERING":
      return isOrderingCorrect(question, given.selectedOptionIds);
    case "MATCHING":
      return isMatchingCorrect(question, given.matches);
    default:
      return false;
  }
}

function isTextAccepted(question: GradingQuestion, text: string | null | undefined): boolean {
  const given = normalizeText(text ?? "");
  return given.length > 0 && acceptedTexts(question).includes(given);
}

/** Cada opción, en orden, es lo que va en un hueco. */
function areGapsCorrect(question: GradingQuestion, texts: string[]): boolean {
  const expected = [...question.options].sort((left, right) => left.position - right.position);
  return (
    expected.length > 0 &&
    texts.length === expected.length &&
    expected.every((option, index) => gapAlternatives(option.label).map(normalizeText).includes(normalizeText(texts[index]!)))
  );
}

/** Llegan los identificadores en el orden que puso la persona. */
function isOrderingCorrect(question: GradingQuestion, orderedOptionIds: string[]): boolean {
  const correctOrder = [...question.options].sort((left, right) => left.position - right.position).map((option) => option.id);
  return (
    correctOrder.length > 0 &&
    orderedOptionIds.length === correctOrder.length &&
    correctOrder.every((id, index) => orderedOptionIds[index] === id)
  );
}

/** Cada opción es una pareja: `label` a la izquierda y `gapMatch` a la derecha. */
function isMatchingCorrect(question: GradingQuestion, matches: SubmittedMatch[]): boolean {
  const pairs = question.options.filter((option) => option.gapMatch !== null && option.gapMatch.trim().length > 0);
  if (pairs.length === 0 || matches.length < pairs.length) {
    return false;
  }
  const submitted = new Map(matches.map((match) => [match.optionId, normalizeText(match.value)]));
  return pairs.every((option) => submitted.get(option.id) === normalizeText(option.gapMatch ?? ""));
}

function correctOptionIds(question: GradingQuestion): string[] {
  return question.options.filter((option) => option.isCorrect).map((option) => option.id);
}

function acceptedTexts(question: GradingQuestion): string[] {
  const explicitlyCorrect = question.options.filter((option) => option.isCorrect);
  const candidates = explicitlyCorrect.length > 0 ? explicitlyCorrect : question.options;
  return uniqueStrings(
    candidates
      .flatMap((option) => [option.label, option.value, option.gapMatch ?? "", ...gapAlternatives(option.label)])
      .map(normalizeText)
  );
}

function sameSet(left: string[], right: string[]): boolean {
  const leftSet = new Set(left);
  return left.length === right.length && right.every((value) => leftSet.has(value));
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function normalizeNullableText(value: string | undefined): string | null {
  const normalized = value === undefined ? "" : value.trim();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Lo escrito a mano no se reprueba por la forma: no cuentan acentos, mayúsculas, dobles
 * espacios ni el punto final que ponen los teclados del teléfono.
 */
function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^[\s.,:!¡?¿"'()]+|[\s.,:!¡?¿"'()]+$/g, "");
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}
