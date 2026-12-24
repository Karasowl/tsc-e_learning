"use client";

/** Las respuestas de una pregunta, según su tipo. Se llenan de corrido: Enter pasa al renglón que sigue o hace otro. */
import type { ClipboardEvent, ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Check, CornerDownRight, Plus, Trash2, X } from "lucide-react";
import { Button, cx, Field, IconButton, Menu } from "@/ui";
import { letterOf, LINES_MAX, LINES_MIN, newLine, type Line, type QuestionDraft } from "./question-draft";
import { Gaps } from "./QuestionGaps";
import { GrowingText, type Go } from "./QuestionText";
import styles from "./question-form.module.css";

export type AnswersProps = {
  draft: QuestionDraft;
  onChange: (lines: Line[]) => void;
  go: Go;
  /** Después del último renglón. */
  onEnd: () => void;
};

/** Cómo se llama cada campo de un renglón, para llevar el cursor. */
export const fieldOf = (line: Line | undefined, part: "texto" | "pareja" | "quitar" = "texto") => `${part}-${line?.key}`;

export function QuestionAnswers(props: AnswersProps) {
  const { draft, onChange } = props;
  switch (draft.type) {
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE":
      return <Options {...props} many={draft.type === "MULTIPLE_CHOICE"} />;
    case "TRUE_FALSE":
      return (
        <Field group label="¿Es verdadera o falsa?">
          {() => (
            <div className={styles.truth}>
              {draft.lines.map((line) => (
                <button
                  key={line.key}
                  type="button"
                  name={fieldOf(line)}
                  aria-pressed={line.correct}
                  onClick={() => onChange(draft.lines.map((other) => ({ ...other, correct: other.key === line.key })))}
                >
                  {line.correct ? <Check aria-hidden /> : null}
                  {line.label}
                </button>
              ))}
            </div>
          )}
        </Field>
      );
    case "SHORT_TEXT":
      return (
        <Field
          group
          label="Respuestas que se aceptan"
          hint="Si se puede decir de varias formas, pon una en cada renglón. No importan los acentos, las mayúsculas ni los signos."
        >
          {() => <Lines {...props} name={(index) => `Respuesta ${index + 1}`} noun="respuesta" placeholder={() => "Escribe la respuesta"} />}
        </Field>
      );
    case "FILL_IN_THE_BLANK":
      return <Gaps {...props} />;
    case "MATCHING":
      return <Pairs {...props} />;
    case "ORDERING":
      return <Steps {...props} />;
  }
}

// ---------------------------------------------------------------------------
// Un renglón por respuesta
// ---------------------------------------------------------------------------

/** Lo que se copia de un documento trae su letra o su viñeta. */
const pieces = (text: string) =>
  text
    .split(/\r?\n/)
    .map((piece) => piece.replace(/^\s*(?:[a-z0-9]{1,2}\s*[).]|[-*•])\s+/i, "").trim())
    .filter(Boolean);

/** El cursor se queda cerca sin abrir el teclado del teléfono. Con los mínimos ya no hay botón para quitar. */
function remove(line: Line, { draft: { type, lines }, onChange, go }: Pick<AnswersProps, "draft" | "onChange" | "go">) {
  const rest = lines.filter((other) => other.key !== line.key);
  const near = rest[Math.min(lines.indexOf(line), rest.length - 1)];
  onChange(rest);
  go(...(rest.length > LINES_MIN[type] ? [fieldOf(near, "quitar")] : []), "agregar");
}

function Lines({
  draft,
  onChange,
  go,
  onEnd,
  name,
  noun,
  placeholder,
  start,
  end
}: AnswersProps & {
  name: (index: number) => string;
  noun: string;
  placeholder: (index: number) => string;
  start?: (line: Line, index: number) => ReactNode;
  /** Lo de la derecha, en vez del botón para quitar. */
  end?: (line: Line, index: number) => ReactNode;
}) {
  const { type, lines } = draft;
  const full = lines.length >= LINES_MAX;
  const add = () => {
    const line = newLine();
    onChange([...lines, line]);
    go(fieldOf(line));
  };
  const next = (line: Line, index: number) => {
    const after = lines[index + 1];
    if (after) {
      go(fieldOf(after));
    } else if (line.label.trim() && !full) {
      add();
    } else {
      onEnd();
    }
  };
  /** Varios renglones pegados son varias respuestas, no una muy larga. */
  const paste = (event: ClipboardEvent, index: number) => {
    const text = event.clipboardData.getData("text");
    const [first, ...others] = pieces(text);
    if (first === undefined || first === text || lines[index]?.label.trim()) {
      return;
    }
    event.preventDefault();
    const all = lines.map((line, at) => (at === index ? { ...line, label: first } : line));
    for (const [step, label] of others.entries()) {
      const line = all[index + 1 + step];
      if (line && !line.label.trim()) {
        all[index + 1 + step] = { ...line, label };
      } else {
        all.splice(index + 1 + step, 0, newLine(label));
      }
    }
    onChange(all.slice(0, LINES_MAX));
  };
  return (
    <>
      <ol className={styles.lines}>
        {lines.map((line, index) => (
          <li key={line.key} className={cx(styles.line, line.correct && styles.right)}>
            {start?.(line, index)}
            <GrowingText
              name={fieldOf(line)}
              aria-label={name(index)}
              placeholder={placeholder(index)}
              maxLength={1000}
              value={line.label}
              onChange={(label) => onChange(lines.map((other) => (other.key === line.key ? { ...other, label } : other)))}
              onEnter={() => next(line, index)}
              onPaste={(event) => paste(event, index)}
            />
            {end ? (
              end(line, index)
            ) : lines.length > LINES_MIN[type] ? (
              <IconButton
                icon={X}
                label={`Quitar la ${name(index).replace(/^./, (letter) => letter.toLowerCase())}`}
                name={fieldOf(line, "quitar")}
                onClick={() => remove(line, { draft, onChange, go })}
              />
            ) : null}
          </li>
        ))}
      </ol>
      {full ? null : (
        <Button variant="quiet" size="sm" icon={Plus} name="agregar" className={styles.add} onClick={add}>
          {`Agregar ${noun}`}
        </Button>
      )}
    </>
  );
}

function Options({ many, ...props }: AnswersProps & { many: boolean }) {
  const { lines } = props.draft;
  const mark = (key: string) =>
    props.onChange(lines.map((line) => (line.key === key ? { ...line, correct: many ? !line.correct : true } : many ? line : { ...line, correct: false })));
  return (
    <Field group label="Opciones" hint={many ? "Toca la letra de todas las que son correctas." : "Toca la letra de la correcta."}>
      {() => (
        <Lines
          {...props}
          name={(index) => `Opción ${letterOf(index)}`}
          noun="opción"
          placeholder={(index) => (index < 2 ? "Escribe una opción" : "Otra opción")}
          start={(line, index) => (
            <button
              type="button"
              className={cx(styles.mark, many && styles.square)}
              aria-pressed={line.correct}
              aria-label={`La ${letterOf(index)} es correcta`}
              onClick={() => mark(line.key)}
            >
              <span>{line.correct ? <Check aria-hidden /> : letterOf(index)}</span>
            </button>
          )}
        />
      )}
    </Field>
  );
}

function Steps(props: AnswersProps) {
  const { lines } = props.draft;
  const move = (index: number, step: number) => {
    const next = [...lines];
    const [line] = next.splice(index, 1);
    if (line) {
      next.splice(index + step, 0, line);
      props.onChange(next);
    }
  };
  return (
    <Field group label="Pasos" hint="Escríbelos en el orden correcto. En el examen salen revueltos.">
      {() => (
        <Lines
          {...props}
          name={(index) => `Paso ${index + 1}`}
          noun="paso"
          placeholder={(index) => (index === 0 ? "Lo primero que se hace" : "Lo que sigue")}
          start={(_, index) => <span className={styles.number}>{index + 1}</span>}
          end={(line, index) => (
            <Menu
              label={`Más acciones del paso ${index + 1}`}
              items={[
                index > 0 && { label: "Subir", icon: ArrowUp, onSelect: () => move(index, -1) },
                index < lines.length - 1 && { label: "Bajar", icon: ArrowDown, onSelect: () => move(index, 1) },
                lines.length > LINES_MIN.ORDERING && {
                  label: "Quitar este paso",
                  icon: Trash2,
                  danger: true,
                  onSelect: () => props.onChange(lines.filter((other) => other.key !== line.key))
                }
              ]}
            />
          )}
        />
      )}
    </Field>
  );
}

function Pairs({ draft, onChange, go, onEnd }: AnswersProps) {
  const { lines } = draft;
  const write = (key: string, patch: Partial<Line>) => onChange(lines.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  const add = () => {
    const line = newLine();
    onChange([...lines, line]);
    go(fieldOf(line));
  };
  return (
    <Field group label="Parejas" hint="Pon juntas las que van una con otra. En el examen salen revueltas.">
      {() => (
        <>
          <ol className={styles.lines}>
            {lines.map((line, index) => {
              const after = lines[index + 1];
              return (
                <li key={line.key} className={cx(styles.line, styles.pair)}>
                  <GrowingText
                    name={fieldOf(line)}
                    aria-label={`Pareja ${index + 1}, de este lado`}
                    placeholder={index === 0 ? "10-4" : "Esto"}
                    maxLength={1000}
                    value={line.label}
                    onChange={(label) => write(line.key, { label })}
                    onEnter={() => (line.label.trim() || line.match.trim() || after ? go(fieldOf(line, "pareja")) : onEnd())}
                  />
                  <ArrowRight className={styles.arrow} aria-hidden />
                  <CornerDownRight className={styles.turn} aria-hidden />
                  <GrowingText
                    name={fieldOf(line, "pareja")}
                    aria-label={`Pareja ${index + 1}, va con`}
                    placeholder={index === 0 ? "Enterado" : "Va con esto"}
                    maxLength={1000}
                    value={line.match}
                    onChange={(match) => write(line.key, { match })}
                    onEnter={() => (after ? go(fieldOf(after)) : line.label.trim() && lines.length < LINES_MAX ? add() : onEnd())}
                  />
                  {lines.length > LINES_MIN.MATCHING ? (
                    <IconButton
                      icon={X}
                      label={`Quitar la pareja ${index + 1}`}
                      name={fieldOf(line, "quitar")}
                      onClick={() => remove(line, { draft, onChange, go })}
                    />
                  ) : null}
                </li>
              );
            })}
          </ol>
          {lines.length < LINES_MAX ? (
            <Button variant="quiet" size="sm" icon={Plus} name="agregar" className={styles.add} onClick={add}>
              Agregar pareja
            </Button>
          ) : null}
        </>
      )}
    </Field>
  );
}
