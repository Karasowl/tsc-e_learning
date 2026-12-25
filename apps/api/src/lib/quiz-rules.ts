/** Reglas de un examen: con cuáles nace y cómo se guarda y se lee cada una. */
import type { FeedbackMode } from "../contract.js";
import { secondsOf } from "./course-editor.js";
import { RANDOM_ORDER } from "./exam-seal.js";
import type { OrgSettings } from "./settings.js";

const FEEDBACK: FeedbackMode[] = ["TOPICS", "ERRORS", "FULL"];

/** Qué ve la persona al terminar. Lo importado trae otros valores: ahí vale el que menos revela. */
export const feedbackOf = (mode: string | null): FeedbackMode => FEEDBACK.find((item) => item === mode) ?? "TOPICS";

/** Reglas de un examen nuevo, según los ajustes de la plataforma. */
export const newExam = ({ exam }: OrgSettings) => ({
  timeLimitSec: secondsOf(exam.timeLimitMin),
  passingScorePercent: exam.passingPercent,
  maxAttempts: exam.maxAttempts,
  lockOnFail: exam.lockOnFail
});

export type QuizChanges = {
  title?: string;
  instructions?: string | null;
  timeLimitMin?: number | null;
  passingPercent?: number;
  maxAttempts?: number | null;
  lockOnFail?: boolean;
  shuffle?: boolean;
  questionsPerAttempt?: number | null;
  feedback?: FeedbackMode;
  hideTimer?: boolean;
};

/** Solo las reglas que vinieron, como se guardan. */
export function quizData(changes: QuizChanges) {
  const { timeLimitMin, passingPercent, shuffle, feedback, hideTimer, ...same } = changes;
  return {
    ...same,
    ...(timeLimitMin === undefined ? {} : { timeLimitSec: secondsOf(timeLimitMin) }),
    ...(passingPercent === undefined ? {} : { passingScorePercent: passingPercent }),
    ...(shuffle === undefined ? {} : { questionsOrder: shuffle ? RANDOM_ORDER : null }),
    ...(feedback === undefined ? {} : { feedbackMode: feedback }),
    ...(hideTimer === undefined ? {} : { hideTimeDisplay: hideTimer })
  };
}
