"use client";

import { Field } from "@/ui";
import { gapsIn, newLine } from "./question-draft";
import type { AnswersProps } from "./QuestionAnswers";
import { GrowingText } from "./QuestionText";
import styles from "./question-form.module.css";

/** Un campo por cada espacio de la frase, y la frase ya completa para comprobarla. */
export function Gaps({ draft: { prompt, lines }, onChange, go, onEnd }: AnswersProps) {
  const gaps = gapsIn(prompt);
  const shown = Array.from({ length: Math.max(1, gaps) }, (_, index) => lines[index]);
  const write = (index: number, label: string) =>
    onChange(Array.from({ length: Math.max(lines.length, index + 1) }, (_, at) => (at === index ? { ...(lines[at] ?? newLine()), label } : (lines[at] ?? newLine()))));
  return (
    <Field
      group
      label={gaps > 1 ? "Qué va en cada espacio" : "Qué va en el espacio"}
      hint={
        gaps === 0
          ? "Todavía no hay espacio en la frase. Escribe tres guiones bajos donde va, o toca Poner espacio."
          : "Si se acepta de varias formas, sepáralas con una diagonal: identificación / INE."
      }
    >
      {() => (
        <>
          <ol className={styles.lines}>
            {shown.map((line, index) => (
              <li key={index} className={styles.line}>
                <span className={styles.number}>{index + 1}</span>
                <GrowingText
                  name={`espacio-${index}`}
                  aria-label={`Espacio ${index + 1}`}
                  placeholder="Lo que debe contestar"
                  maxLength={1000}
                  value={line?.label ?? ""}
                  onChange={(label) => write(index, label)}
                  onEnter={() => (index < shown.length - 1 ? go(`espacio-${index + 1}`) : onEnd())}
                />
              </li>
            ))}
          </ol>
          {gaps > 0 && shown.some((line) => line?.label.trim()) ? (
            <p className={styles.reads}>
              <small>Así se lee</small>
              {prompt.split(/_{3,}/).map((piece, index) => (
                <span key={index}>
                  {piece}
                  {index < gaps ? <b>{lines[index]?.label.split(/\s+\/\s+|\|/)[0]?.trim() || "…"}</b> : null}
                </span>
              ))}
            </p>
          ) : null}
        </>
      )}
    </Field>
  );
}
