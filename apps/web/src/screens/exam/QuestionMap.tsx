"use client";

/** Los números de todas las preguntas: cuáles van contestadas, cuáles faltan y cuáles marcó para revisar. */
import { Check, Flag } from "lucide-react";
import type { ExamAttempt } from "@/lib/contract";
import { isAnswered } from "@/parts/question";
import { cx } from "@/ui";
import type { Progress } from "./draft";
import styles from "./map.module.css";

export type MapItem = { id: string; number: number; answered: boolean; flagged: boolean };

export const mapOf = (paper: ExamAttempt, progress: Progress): MapItem[] =>
  paper.questions.map((question, index) => ({
    id: question.id,
    number: index + 1,
    answered: isAnswered(question, progress.answers[question.id]?.answer),
    flagged: progress.flagged.includes(question.id)
  }));

export function QuestionMap({ items, current, onPick }: { items: MapItem[]; current?: string; onPick: (id: string) => void }) {
  return (
    <ol className={styles.map}>
      {items.map(({ id, number, answered, flagged }) => (
        <li key={id}>
          <button
            type="button"
            className={cx(styles.number, answered && styles.answered)}
            aria-label={`Pregunta ${number}, ${answered ? "contestada" : "sin contestar"}${flagged ? ", marcada para revisar" : ""}`}
            {...(id === current ? { "aria-current": "step" as const } : {})}
            onClick={() => onPick(id)}
          >
            {number}
            {answered ? <Check className={styles.check} aria-hidden /> : null}
            {flagged ? <Flag className={styles.flag} aria-hidden /> : null}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Qué quiere decir cada marca. */
export const MapLegend = () => (
  <ul className={styles.legend}>
    <li>
      <span className={cx(styles.sample, styles.answered)}>
        <Check aria-hidden />
      </span>
      Contestada
    </li>
    <li>
      <span className={styles.sample} />
      Sin contestar
    </li>
    <li>
      <Flag className={styles.legendFlag} aria-hidden />
      Para revisar
    </li>
  </ul>
);
