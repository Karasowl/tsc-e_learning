"use client";

/**
 * Escribir una pregunta sin salir de la lista. Se puede llenar completa con el teclado: Enter va de
 * la pregunta a las respuestas, de ahí al tema, y en el tema guarda.
 */
import { useEffect, useRef, useState } from "react";
import { AlignLeft, ChevronDown, ImageIcon, Lightbulb, Scale, TextCursorInput, X, type LucideIcon } from "lucide-react";
import { api, upload } from "@/lib/api";
import type { QuestionEditor, QuestionInput, QuestionType, UploadedFile } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { useDirtyGuard } from "@/lib/form";
import { normalize } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { QUESTION_LABEL } from "@/parts/question";
import { Button, Callout, Chips, confirmLeave, Field, IconButton, ImageField, Menu, NumberField, Problem, TextArea, TextField } from "@/ui";
import { changePrompt, changesIn, changeType, insertGap, isBlank, toInput, type QuestionDraft } from "./question-draft";
import { fieldOf, QuestionAnswers } from "./QuestionAnswers";
import { GrowingText, useCursor } from "./QuestionText";
import { QUESTION_TYPES, type Quiz } from "./quiz-words";
import styles from "./question-form.module.css";

const ASK: Record<QuestionType, { label: string; example: string }> = {
  SINGLE_CHOICE: { label: "Pregunta", example: "¿Quién autoriza la entrada de una visita?" },
  MULTIPLE_CHOICE: { label: "Pregunta", example: "¿Qué se anota de cada visita?" },
  TRUE_FALSE: { label: "Afirmación", example: "El gafete se devuelve al salir." },
  FILL_IN_THE_BLANK: { label: "Frase", example: "Toda visita entrega su ___ y recibe un ___." },
  SHORT_TEXT: { label: "Pregunta", example: "¿Con qué clave se pide apoyo por radio?" },
  MATCHING: { label: "Qué hay que relacionar", example: "Relaciona cada clave con lo que quiere decir." },
  ORDERING: { label: "Qué hay que ordenar", example: "Pon en orden los pasos para revisar un vehículo." }
};

/** Lo que casi ninguna pregunta lleva. No estorba hasta que se pide. */
type Extra = "explanation" | "image" | "description" | "points";
const extrasIn = ({ explanation, image, description, points }: QuestionDraft): Extra[] => [
  ...(explanation ? (["explanation"] as const) : []),
  ...(image ? (["image"] as const) : []),
  ...(description ? (["description"] as const) : []),
  ...(points === 1 ? [] : (["points"] as const))
];

export function QuestionForm({
  quiz,
  question,
  start,
  number,
  onSaved,
  onClose
}: {
  quiz: Quiz;
  /** Sin esto es una pregunta nueva. */
  question?: QuestionEditor;
  start: QuestionDraft;
  number: number;
  onSaved: (quiz: Quiz, another: boolean) => void;
  onClose: () => void;
}) {
  const me = useMe();
  const [draft, setDraft] = useState(start);
  const [extras, setExtras] = useState(() => extrasIn(start));
  const [asked, setAsked] = useState<Extra | null>(null);
  const [untitled, setUntitled] = useState(false);
  const { box, go } = useCursor<HTMLFormElement>();
  const prompt = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  const set = (patch: Partial<QuestionDraft>) => setDraft((now) => ({ ...now, ...patch }));

  const dirty = question ? Object.keys(changesIn(start, draft)).length > 0 : !isBlank(draft);
  useDirtyGuard(dirty);
  const save = useAction(
    (input: Partial<QuestionInput>) =>
      question ? api.put<Quiz>(`/admin/questions/${question.id}`, input) : api.post<Quiz>(`/admin/quizzes/${quiz.id}/questions`, input),
    { inline: true }
  );
  const [progress, setProgress] = useState<number | null>(null);
  const image = useAction(
    (file: File) => upload<UploadedFile>("/assets", file, { fields: { purpose: "question", courseId: quiz.courseId }, onProgress: setProgress }),
    { inline: true, onDone: ({ id, url }) => set({ image: { id, url } }) }
  );

  const isNew = question === undefined;
  useEffect(() => {
    const form = box.current;
    if (form) {
      // Al abrir una que ya estaba, en el teléfono primero se lee: que no salga el teclado.
      const writes = isNew || window.matchMedia("(pointer: fine)").matches;
      (writes ? prompt.current : form)?.focus({ preventScroll: true });
      // Solo se mueve la página si no se alcanza a ver lo que se va a llenar.
      const { top } = form.getBoundingClientRect();
      if (top < 0 || top > window.innerHeight * 0.4) {
        form.scrollIntoView({ block: "start" });
      }
    }
  }, [isNew, box]);
  useEffect(() => {
    if (caret.current !== null) {
      prompt.current?.focus();
      prompt.current?.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
  });

  const submit = async (another: boolean) => {
    if (!draft.prompt.trim()) {
      setUntitled(true);
      go("enunciado");
      return;
    }
    if (question && !dirty) {
      onClose();
      return;
    }
    // El mismo tema escrito de otro modo juntaría sus resultados aparte.
    const topic = quiz.topics.find((known) => normalize(known) === normalize(draft.topic)) ?? draft.topic;
    const ready = { ...draft, topic };
    const saved = await save.run(question ? changesIn(start, ready) : toInput(ready));
    if (saved) {
      onSaved(saved, another);
    }
  };
  const cancel = async () => {
    if (!dirty || (await confirmLeave())) {
      onClose();
    }
  };
  const putGap = () => {
    const { selectionStart, selectionEnd } = prompt.current ?? { selectionStart: draft.prompt.length, selectionEnd: draft.prompt.length };
    const next = insertGap(draft, selectionStart, selectionEnd);
    setDraft(next.draft);
    caret.current = next.caret;
  };
  const show = (extra: Extra) => {
    setExtras([...extras, extra]);
    setAsked(extra);
  };

  const { type } = draft;
  const { label, example } = ASK[type];
  const Icon = QUESTION_TYPES.find((option) => option.type === type)?.icon;
  const typed = normalize(draft.topic);
  const known = quiz.topics.find((topic) => normalize(topic) === typed);
  const topics = (typed && !known ? quiz.topics.filter((topic) => normalize(topic).includes(typed)) : quiz.topics).slice(0, 8);
  const more: Array<[Extra, LucideIcon, string]> = [
    ["explanation", Lightbulb, "Explicación"],
    ...(can(me, "COURSES_CREATE") ? ([["image", ImageIcon, "Imagen"]] satisfies Array<[Extra, LucideIcon, string]>) : []),
    ["description", AlignLeft, "Texto de apoyo"],
    ["points", Scale, "Vale 1 punto"]
  ];
  const hidden = more.filter(([extra]) => !extras.includes(extra));

  return (
    <form
      ref={box}
      noValidate
      tabIndex={-1}
      className={styles.form}
      aria-label={question ? `Pregunta ${number}` : "Pregunta nueva"}
      onSubmit={(event) => {
        event.preventDefault();
        void submit(!question);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          // Si sigue su camino, este mismo Escape cierra la pregunta de salir en cuanto se abre.
          event.preventDefault();
          void cancel();
        }
      }}
    >
      <div className={styles.head}>
        <h3>{question ? `Pregunta ${number}` : `Pregunta ${number}, nueva`}</h3>
        <IconButton icon={X} label="Cerrar" onClick={() => void cancel()} />
      </div>
      {question?.problem && !dirty ? <Callout tone="warn">{question.problem}</Callout> : null}

      <Field group label="Tipo">
        {() => (
          <Menu
            label="Tipo de pregunta"
            trigger={(props) => (
              <button type="button" className={styles.type} {...props}>
                {Icon ? <Icon aria-hidden /> : null}
                <span>{QUESTION_LABEL[type]}</span>
                <ChevronDown aria-hidden />
              </button>
            )}
            items={QUESTION_TYPES.map((option) => ({
              label: QUESTION_LABEL[option.type],
              hint: option.example,
              icon: option.icon,
              onSelect: () => {
                setDraft(changeType(draft, option.type));
                if (!draft.prompt.trim()) {
                  go("enunciado");
                }
              }
            }))}
          />
        )}
      </Field>

      <Field
        label={label}
        error={untitled && !draft.prompt.trim() ? "Falta escribirla." : undefined}
        hint={type === "FILL_IN_THE_BLANK" ? "Escríbela completa, selecciona la palabra que deben contestar y toca Poner espacio. También vale escribir tres guiones bajos: ___" : undefined}
      >
        {(wired) => (
          <>
            <GrowingText
              {...wired}
              ref={prompt}
              name="enunciado"
              className={styles.prompt}
              placeholder={`Ejemplo: ${example}`}
              maxLength={4000}
              value={draft.prompt}
              onChange={(text) => setDraft(changePrompt(draft, text))}
              onEnter={() => go(type === "FILL_IN_THE_BLANK" ? "espacio-0" : fieldOf(draft.lines[0]), "tema")}
            />
            {type === "FILL_IN_THE_BLANK" ? (
              <Button size="sm" className={styles.gap} icon={TextCursorInput} onClick={putGap}>
                Poner espacio
              </Button>
            ) : null}
          </>
        )}
      </Field>

      <QuestionAnswers draft={draft} onChange={(lines) => set({ lines })} go={go} onEnd={() => go("tema")} />

      <div className={styles.topic}>
        <TextField
          label="Tema"
          optional
          name="tema"
          hint="Es lo que después dice qué hay que reforzar."
          placeholder="Ejemplo: Control de accesos"
          maxLength={120}
          autoCapitalize="sentences"
          value={draft.topic}
          onChange={(topic) => set({ topic })}
        />
        {topics.length > 0 ? (
          <Chips
            label="Temas del curso"
            hideLabel
            single
            value={known ? [known] : []}
            options={topics.map((topic) => ({ value: topic, label: topic }))}
            onChange={([topic]) => set({ topic: topic ?? "" })}
          />
        ) : null}
      </div>

      {extras.includes("explanation") ? (
        <TextArea
          label="Explicación"
          hint="Por qué es la correcta. Sale en el resultado junto con la respuesta, si las reglas la enseñan."
          rows={2}
          maxLength={4000}
          autoFocus={asked === "explanation"}
          value={draft.explanation}
          onChange={(explanation) => set({ explanation })}
        />
      ) : null}
      {extras.includes("image") ? (
        <Field group label="Imagen">
          {() => (
            <ImageField
              contain
              url={draft.image?.url ?? null}
              alt="Imagen de la pregunta"
              busy={image.busy}
              progress={progress}
              disabled={!can(me, "COURSES_CREATE")}
              onPick={(file) => void image.run(file)}
              onRemove={() => set({ image: null })}
            />
          )}
        </Field>
      ) : null}
      {extras.includes("description") ? (
        <TextArea
          label="Texto de apoyo"
          hint="Sale debajo de la pregunta. Sirve para contar el caso o aclarar algo."
          rows={2}
          maxLength={4000}
          autoFocus={asked === "description"}
          value={draft.description}
          onChange={(description) => set({ description })}
        />
      ) : null}
      {extras.includes("points") ? (
        <NumberField
          className={styles.points ?? ""}
          label="Puntos"
          hint="Lo normal es 1. Una de 2 pesa el doble en la calificación."
          min={1}
          max={100}
          decimals
          placeholder="1"
          value={draft.points}
          onChange={(points) => set({ points })}
        />
      ) : null}
      {hidden.length > 0 ? (
        <div className={styles.extras}>
          {hidden.map(([extra, ExtraIcon, text]) => (
            <Button key={extra} size="sm" variant="quiet" icon={ExtraIcon} onClick={() => show(extra)}>
              {text}
            </Button>
          ))}
        </div>
      ) : null}

      <div className={styles.foot} data-pinned>
        <Problem of={save.problem ?? image.problem} />
        <div className={styles.buttons}>
          {question ? (
            <Button type="submit" variant="primary" busy={save.busy} disabled={image.busy}>
              Guardar pregunta
            </Button>
          ) : (
            <>
              <Button busy={save.busy} disabled={image.busy} onClick={() => void submit(false)}>
                Guardar
              </Button>
              <Button type="submit" variant="primary" disabled={save.busy || image.busy}>
                Guardar y hacer otra
              </Button>
            </>
          )}
        </div>
      </div>
    </form>
  );
}
