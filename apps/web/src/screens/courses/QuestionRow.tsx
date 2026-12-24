"use client";

/** Una pregunta en la lista: qué pregunta, cuál es la correcta, su tema y lo que vale. */
import { useId } from "react";
import { Check, TriangleAlert } from "lucide-react";
import type { QuestionEditor } from "@/lib/contract";
import { plural } from "@/lib/format";
import { QUESTION_LABEL } from "@/parts/question";
import { Menu, type MenuItem } from "@/ui";
import { rightAnswers } from "./quiz-words";
import styles from "./quiz.module.css";

/** Las correctas que caben sin que el renglón estorbe. */
const RIGHT_MAX = 3;

export function QuestionRow({
  question,
  number,
  edit
}: {
  question: QuestionEditor;
  number: number;
  /** Sin esto solo se lee. */
  edit?: { open: () => void; more: MenuItem[] };
}) {
  const detailId = useId();
  const { prompt, type, topic, points, problem, imageUrl } = question;
  const right = rightAnswers(question);
  const inside = (
    <>
      <span className={styles.number}>{number}</span>
      <span className={styles.what}>
        <strong>{prompt || "Falta escribir la pregunta"}</strong>
        <span id={detailId} className={styles.detail}>
          {problem ? (
            <span className={styles.problem}>
              <TriangleAlert aria-hidden />
              {problem}
            </span>
          ) : (
            right.slice(0, RIGHT_MAX).map((answer, index) => (
              <span key={index} className={styles.right}>
                {type === "ORDERING" ? <b>{index + 1}</b> : <Check aria-label="Correcta" />}
                {answer}
              </span>
            ))
          )}
          {!problem && right.length > RIGHT_MAX ? <span className={styles.others}>y {right.length - RIGHT_MAX} más</span> : null}
          <small>{[QUESTION_LABEL[type], topic ?? "Sin tema", plural(points, "punto", "puntos").replace(" ", "\u00a0"), imageUrl && "Con imagen"].filter(Boolean).join(" · ")}</small>
        </span>
      </span>
    </>
  );
  return edit ? (
    <div className={styles.row}>
      <button
        type="button"
        name={`pregunta-${question.id}`}
        className={styles.open}
        aria-label={`Editar la pregunta ${number}${prompt ? `: ${prompt}` : ""}`}
        aria-describedby={detailId}
        onClick={edit.open}
      >
        {inside}
      </button>
      <Menu label={`Más acciones de la pregunta ${number}`} items={edit.more} />
    </div>
  ) : (
    <div className={styles.row}>
      <div className={styles.open}>{inside}</div>
    </div>
  );
}
