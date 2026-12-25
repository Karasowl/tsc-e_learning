"use client";

/**
 * Una pregunta de examen. Es la misma para quien la contesta y para quien la arma y quiere ver
 * cómo queda.
 *
 *   <QuestionView question={question} answer={answers[question.id]} onChange={save} kicker="Pregunta 3 de 12" />
 */
import { Fragment, useId, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, CircleCheck, CircleX, Lightbulb, ZoomIn } from "lucide-react";
import { fileUrl } from "@/lib/api";
import type { ExamAnswer, ExamQuestion, QuestionType, ResultQuestion } from "@/lib/contract";
import { Button, cx, Dialog, IconButton, Listen, Pill, SelectField, TextField } from "@/ui";
import styles from "./question.module.css";

export const QUESTION_LABEL: Record<QuestionType, string> = {
  SINGLE_CHOICE: "Una respuesta correcta",
  MULTIPLE_CHOICE: "Varias correctas",
  TRUE_FALSE: "Verdadero o falso",
  FILL_IN_THE_BLANK: "Completar la frase",
  SHORT_TEXT: "Respuesta corta",
  MATCHING: "Relacionar",
  ORDERING: "Ordenar pasos"
};

/** Qué hay que hacer, en una frase. */
const HOW: Record<QuestionType, string> = {
  SINGLE_CHOICE: "Escoge una respuesta.",
  MULTIPLE_CHOICE: "Puede haber más de una correcta. Marca todas las que lo sean.",
  TRUE_FALSE: "¿Es verdadero o falso?",
  FILL_IN_THE_BLANK: "Escribe lo que falta.",
  SHORT_TEXT: "Escribe tu respuesta con pocas palabras.",
  MATCHING: "Escoge la pareja de cada uno.",
  ORDERING: "Ponlos en orden con las flechas."
};

/** Ya está contestada completa. A medias cuenta como sin contestar, para poder avisarlo. */
export function isAnswered(question: ExamQuestion, answer: ExamAnswer | undefined): boolean {
  if (!answer) {
    return false;
  }
  switch (question.type) {
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE":
    case "TRUE_FALSE":
      return (answer.selectedOptionIds?.length ?? 0) > 0;
    case "ORDERING":
      return answer.selectedOptionIds?.length === question.options.length;
    case "SHORT_TEXT":
      return Boolean(answer.text?.trim());
    case "FILL_IN_THE_BLANK":
      return question.gaps > 1
        ? Array.from({ length: question.gaps }, (_, index) => answer.texts?.[index]?.trim()).every(Boolean)
        : Boolean(answer.text?.trim());
    case "MATCHING":
      return question.options.every((option) => answer.matches?.some((match) => match.optionId === option.id && match.value));
  }
}

type Props = {
  question: ExamQuestion;
  answer: ExamAnswer | undefined;
  onChange: (answer: ExamAnswer) => void;
};

export function QuestionView({ question, answer, onChange, kicker }: Props & { /** Encima de la pregunta: "Pregunta 3 de 12". */ kicker?: ReactNode }) {
  const titleId = useId();
  const [zoom, setZoom] = useState(false);
  const image = fileUrl(question.imageUrl);
  const spoken = [
    question.prompt.replace(/_{3,}/g, " espacio en blanco "),
    question.description,
    ...question.options.map((option, index) => (question.type === "TRUE_FALSE" ? null : `${letter(index)}: ${option.label}`))
  ]
    .filter(Boolean)
    .join(". ");
  const props = { question, answer, onChange };
  return (
    <section className={styles.question} aria-labelledby={titleId}>
      <div className={styles.head}>
        <span className={styles.kicker}>{kicker}</span>
        <Listen text={spoken} />
      </div>
      <h2 id={titleId} className={styles.prompt}>
        {question.type === "FILL_IN_THE_BLANK" ? <WithGaps question={question} answer={answer} /> : question.prompt}
      </h2>
      {question.description ? <p className={styles.description}>{question.description}</p> : null}
      {image ? (
        <>
          <button type="button" className={styles.image} onClick={() => setZoom(true)}>
            <img src={image} alt="Imagen de la pregunta" />
            <span>
              <ZoomIn aria-hidden />
              Ver más grande
            </span>
          </button>
          <Dialog open={zoom} onClose={() => setZoom(false)} title="Imagen de la pregunta" size="large">
            <img src={image} alt="Imagen de la pregunta" className={styles.zoomed} />
          </Dialog>
        </>
      ) : null}
      <p className={styles.how}>{HOW[question.type]}</p>
      {question.type === "SHORT_TEXT" || question.type === "FILL_IN_THE_BLANK" ? (
        <Texts {...props} />
      ) : question.type === "MATCHING" ? (
        <Matching {...props} />
      ) : question.type === "ORDERING" ? (
        <Ordering {...props} />
      ) : (
        <Options {...props} labelledBy={titleId} />
      )}
    </section>
  );
}

const letter = (index: number) => String.fromCharCode(65 + index);

function Options({ question, answer, onChange, labelledBy }: Props & { labelledBy: string }) {
  const many = question.type === "MULTIPLE_CHOICE";
  const two = question.type === "TRUE_FALSE";
  const chosen = answer?.selectedOptionIds ?? [];
  return (
    <div className={cx(styles.options, two && styles.two)} role={many ? "group" : "radiogroup"} aria-labelledby={labelledBy}>
      {question.options.map((option, index) => {
        const on = chosen.includes(option.id);
        return (
          <label key={option.id} className={cx(styles.option, on && styles.on)}>
            <input
              className="sr-only"
              type={many ? "checkbox" : "radio"}
              name={question.id}
              checked={on}
              onChange={() =>
                onChange({
                  questionId: question.id,
                  selectedOptionIds: many ? (on ? chosen.filter((id) => id !== option.id) : [...chosen, option.id]) : [option.id]
                })
              }
            />
            <span className={cx(styles.letter, many && styles.square)} aria-hidden>
              {on ? <Check /> : two ? null : letter(index)}
            </span>
            <span>{option.label}</span>
          </label>
        );
      })}
    </div>
  );
}

/** El enunciado con sus huecos, que se van llenando con lo que escribe. */
function WithGaps({ question, answer }: Omit<Props, "onChange">) {
  const pieces = question.prompt.split(/_{3,}/);
  const texts = question.gaps > 1 ? (answer?.texts ?? []) : [answer?.text ?? ""];
  return pieces.map((piece, index) => (
    <Fragment key={index}>
      {piece}
      {index < pieces.length - 1 ? (
        <span className={cx(styles.gap, texts[index]?.trim() && styles.filled)}>{texts[index]?.trim() || (question.gaps > 1 ? index + 1 : "\u00a0")}</span>
      ) : null}
    </Fragment>
  ));
}

function Texts({ question, answer, onChange }: Props) {
  const several = question.type === "FILL_IN_THE_BLANK" && question.gaps > 1;
  if (!several) {
    return (
      <TextField
        label="Tu respuesta"
        value={answer?.text ?? ""}
        onChange={(text) => onChange({ questionId: question.id, text })}
        maxLength={200}
        autoComplete="off"
      />
    );
  }
  const texts = Array.from({ length: question.gaps }, (_, index) => answer?.texts?.[index] ?? "");
  return (
    <div className={styles.texts}>
      {texts.map((text, index) => (
        <TextField
          key={index}
          label={`Espacio ${index + 1}`}
          value={text}
          onChange={(next) => onChange({ questionId: question.id, texts: texts.map((old, other) => (other === index ? next : old)) })}
          maxLength={200}
          autoComplete="off"
        />
      ))}
    </div>
  );
}

function Matching({ question, answer, onChange }: Props) {
  const matches = new Map(answer?.matches?.map((match) => [match.optionId, match.value]));
  const used = new Set(matches.values());
  return (
    <div className={styles.matching}>
      {question.options.map((option) => {
        const value = matches.get(option.id) ?? "";
        return (
          <SelectField
            key={option.id}
            label={option.label}
            value={value}
            empty="Escoge la pareja"
            options={question.matchPool.map((item) => ({ value: item, label: used.has(item) && item !== value ? `${item} (ya la usaste)` : item }))}
            onChange={(picked) => {
              const next = [...new Map(matches).set(option.id, picked)].filter(([, item]) => item);
              onChange({ questionId: question.id, matches: next.map(([optionId, item]) => ({ optionId, value: item })) });
            }}
          />
        );
      })}
    </div>
  );
}

function Ordering({ question, answer, onChange }: Props) {
  const saved = answer?.selectedOptionIds ?? [];
  const ids = saved.length === question.options.length ? saved : question.options.map((option) => option.id);
  const labels = new Map(question.options.map((option) => [option.id, option.label]));
  const [moved, setMoved] = useState<string | null>(null);
  const move = (from: number, step: number) => {
    const to = from + step;
    const next = [...ids];
    const [item] = next.splice(from, 1);
    if (item && to >= 0 && to < ids.length) {
      next.splice(to, 0, item);
      setMoved(item);
      onChange({ questionId: question.id, selectedOptionIds: next });
    }
  };
  return (
    <>
      <ol className={styles.ordering}>
        {ids.map((id, index) => (
          <li key={id} className={cx(moved === id && styles.on)}>
            <span className={styles.letter} aria-hidden>
              {index + 1}
            </span>
            <span className={styles.step}>{labels.get(id)}</span>
            {/* En la orilla la flecha no hace nada, pero conserva el foco: con `disabled` se perdería. */}
            <IconButton boxed icon={ArrowUp} label={`Subir: ${labels.get(id)}`} aria-disabled={index === 0} onClick={() => move(index, -1)} />
            <IconButton boxed icon={ArrowDown} label={`Bajar: ${labels.get(id)}`} aria-disabled={index === ids.length - 1} onClick={() => move(index, 1)} />
          </li>
        ))}
      </ol>
      <p className="sr-only" role="status">
        {moved ? `${labels.get(moved)}: ahora va en el lugar ${ids.indexOf(moved) + 1} de ${ids.length}.` : null}
      </p>
      {saved.length === 0 ? (
        <Button icon={Check} onClick={() => onChange({ questionId: question.id, selectedOptionIds: ids })}>
          Ya están en orden
        </Button>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Cómo le fue
// ---------------------------------------------------------------------------

/** Una pregunta ya calificada: qué puso, cuál era y por qué. `mine`: se le habla a quien la contestó. */
export function QuestionResult({
  number,
  question,
  mine
}: {
  number?: number;
  question: Pick<ResultQuestion, "prompt" | "topic" | "correct" | "given" | "expected" | "explanation">;
  mine?: boolean;
}) {
  const { correct, given, expected, explanation, topic } = question;
  return (
    <article className={cx(styles.result, correct ? styles.right : styles.wrong)}>
      <header>
        {correct ? <CircleCheck aria-hidden /> : <CircleX aria-hidden />}
        <span>
          {number ? `Pregunta ${number}. ` : ""}
          {correct ? "Correcta" : "Incorrecta"}
        </span>
        {topic ? <Pill>{topic}</Pill> : null}
      </header>
      <h3>{question.prompt}</h3>
      <dl>
        <div>
          <dt>{mine ? "Contestaste" : "Contestó"}</dt>
          <dd>{given ? <Lines of={given} /> : "Sin contestar"}</dd>
        </div>
        {!correct && expected ? (
          <div className={styles.expected}>
            <dt>Lo correcto</dt>
            <dd>
              <Lines of={expected} />
            </dd>
          </div>
        ) : null}
      </dl>
      {explanation ? (
        <p className={styles.why}>
          <Lightbulb aria-hidden />
          <span>{explanation}</span>
        </p>
      ) : null}
    </article>
  );
}

/** Varias respuestas vienen una por renglón. */
function Lines({ of }: { of: string }) {
  const lines = of.split("\n");
  return lines.length > 1 ? (
    <ul>
      {lines.map((line, index) => (
        <li key={index}>{line}</li>
      ))}
    </ul>
  ) : (
    of
  );
}
