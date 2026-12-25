"use client";

/** Cómo queda el examen, en una frase. Cambia mientras se escriben las reglas. */
import type { ReactNode } from "react";
import { numberText } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { Card, cx, Facts, Stack } from "@/ui";
import { examInWords, isReady, topicCounts, type Quiz, type ShapeRules } from "./quiz-words";
import styles from "./quiz.module.css";

/** El resumen va arriba en el teléfono y al lado en la computadora. */
export const Desk = ({ side, pinned, children }: { side: ReactNode; /** En el teléfono no se va al bajar. */ pinned?: boolean; children: ReactNode }) => (
  <div className={styles.desk}>
    <div className={cx(styles.side, pinned && styles.pinned)}>{side}</div>
    <div className={styles.main}>{children}</div>
  </div>
);

export function QuizSummary({ quiz, rules = quiz, brief }: { quiz: Quiz; rules?: ShapeRules; /** Solo la frase: hay que ver también lo que se cambia. */ brief?: boolean }) {
  const wide = useMedia("(min-width: 1024px)");
  const { questions, status, canEdit } = quiz;
  const ready = questions.filter(isReady);
  const topics = topicCounts(ready);
  const untold = ready.length - topics.reduce((sum, [, count]) => sum + count, 0);
  return (
    <Card>
      <Stack gap={3}>
        <div className={styles.words} aria-live="polite">
          <small>Así queda</small>
          <p>{examInWords(rules, questions)}</p>
        </div>
        {canEdit && (wide || !brief) && status !== "ARCHIVED" ? (
          <p className={styles.note}>
            {status === "PUBLISHED"
              ? "Lo que cambies vale para quien lo empiece desde ahora. No cambia a quien ya lo está presentando ni las calificaciones de antes."
              : "En borrador nadie lo presenta. Publícalo cuando esté listo."}
          </p>
        ) : null}
        {wide && topics.length > 0 ? (
          <div className={styles.topics}>
            <small>Preguntas por tema</small>
            <Facts items={[...topics.map(([topic, count]): [string, string] => [topic, numberText(count)]), untold > 0 && ["Sin tema", numberText(untold)]]} />
          </div>
        ) : null}
      </Stack>
    </Card>
  );
}
