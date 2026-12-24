/** Contesta un examen como lo haría una persona: unas bien, otras con el error de siempre. */
import type { ExamAnswer, ExamQuestion } from "../src/contract.js";
import { COURSES } from "./courses/index.js";
import type { DemoQuestion } from "./types.js";

const QUESTIONS = new Map(COURSES.flatMap((course) => course.quizzes.flatMap((quiz) => quiz.questions)).map((item) => [item.prompt, item]));

export function sourceOf(question: ExamQuestion): DemoQuestion {
  const source = QUESTIONS.get(question.prompt);
  if (!source) {
    throw new Error(`No encuentro en los cursos de ejemplo la pregunta "${question.prompt}"`);
  }
  return source;
}

/** La primera de las formas que se aceptan. */
const firstForm = (label: string) => label.split(" / ")[0]!;

export function answer(question: ExamQuestion, right: boolean): ExamAnswer {
  const { options } = sourceOf(question);
  const questionId = question.id;
  const idOf = (label: string) => question.options.find((option) => option.label === label)!.id;
  const idsOf = (correct: boolean) => options.filter((option) => Boolean(option.correct) === correct).map((option) => idOf(option.label));

  switch (question.type) {
    case "SINGLE_CHOICE":
    case "TRUE_FALSE":
      return { questionId, selectedOptionIds: idsOf(right).slice(0, 1) };
    case "MULTIPLE_CHOICE":
      return { questionId, selectedOptionIds: right ? idsOf(true) : [...idsOf(true).slice(1), ...idsOf(false).slice(0, 1)] };
    case "ORDERING": {
      const [first, second, ...rest] = options.map((option) => idOf(option.label));
      return { questionId, selectedOptionIds: right ? [first!, second!, ...rest] : [second!, first!, ...rest] };
    }
    case "MATCHING": {
      const values = options.map((option) => option.match!);
      const given = right ? values : [...values.slice(1), values[0]!];
      return { questionId, matches: options.map((option, index) => ({ optionId: idOf(option.label), value: given[index]! })) };
    }
    case "FILL_IN_THE_BLANK":
      if (question.gaps > 1) {
        return { questionId, texts: options.map((option, index) => (right || index > 0 ? firstForm(option.label) : "no me acuerdo")) };
      }
      return { questionId, text: right ? firstForm(options[0]!.label) : "no me acuerdo" };
    case "SHORT_TEXT":
      return { questionId, text: right ? firstForm(options[0]!.label) : "no me acuerdo" };
  }
}
