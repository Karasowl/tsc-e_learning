"use client";

/** Las preguntas del examen: escribirlas, corregirlas en su lugar, copiarlas, ordenarlas y pegarlas de un documento. */
import { useState } from "react";
import { ArrowUpDown, ClipboardPaste, Copy, Eye, ListOrdered, Plus, SquarePen, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { QuestionEditor } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { mayLeave } from "@/lib/router";
import { askText, Button, Buttons, Callout, confirmAction, cx, Empty, Section, Stack, toast } from "@/ui";
import { blankDraft, draftOf } from "./question-draft";
import { QuestionForm } from "./QuestionForm";
import { QuestionRow } from "./QuestionRow";
import { useCursor } from "./QuestionText";
import { isReady, pointsOf, type Quiz } from "./quiz-words";
import { QuizOrder } from "./QuizOrder";
import { QuizPaste } from "./QuizPaste";
import { Desk, QuizSummary } from "./QuizSummary";
import styles from "./quiz.module.css";

export const NEW = "nueva";

export type Editing = {
  /** La pregunta que se está escribiendo: su id, "nueva" o nada. */
  open: string;
  /** Pregunta antes si hay algo a medias. */
  ask: (id: string) => void;
  /** Sin preguntar: ya se guardó. */
  show: (id: string) => void;
};

export function QuizQuestions({ quiz, change, editing: { open, ask, show }, onPreview }: { quiz: Quiz; change: (quiz: Quiz) => void; editing: Editing; onPreview: (id: string) => void }) {
  const wide = useMedia("(min-width: 1024px)");
  const [mode, setMode] = useState<"order" | "paste" | null>(null);
  /** Cuántas nuevas lleva de corrido: cada una empieza en blanco. */
  const [round, setRound] = useState(0);
  const { box, go } = useCursor<HTMLOListElement>();
  const act = useAction((work: () => Promise<Quiz>) => work(), { onDone: change });
  const { questions, canEdit, status } = quiz;
  const broken = questions.filter((question) => !isReady(question));
  const published = status === "PUBLISHED";
  const placeOf = (id: string) => questions.findIndex((question) => question.id === id) + 1;

  const close = (id: string) => {
    show("");
    go(`pregunta-${id}`, "agregar-pregunta");
  };
  const saved = (next: Quiz, id: string | undefined, another: boolean) => {
    const question = id ? next.questions.find((other) => other.id === id) : next.questions.at(-1);
    // Siempre con las mismas palabras: al hacer varias de corrido los avisos no se amontonan. Qué le falta lo dice su renglón.
    if (question?.problem) {
      toast.info("Pregunta guardada. Le falta algo.");
    } else {
      toast.ok("Pregunta guardada");
    }
    change(next);
    if (another) {
      setRound(round + 1);
    } else {
      close(question?.id ?? "");
    }
  };

  const duplicate = async (question: QuestionEditor) => {
    if (!(await mayLeave())) {
      return;
    }
    const next = await act.run(() => api.post<Quiz>(`/admin/questions/${question.id}/duplicate`));
    const copy = next?.questions[next.questions.findIndex(({ id }) => id === question.id) + 1];
    if (copy) {
      toast.ok("Esta es la copia. Cámbiale lo que necesites.");
      show(copy.id);
    }
  };
  const place = async (question: QuestionEditor) => {
    const from = placeOf(question.id);
    const answer = await askText({
      title: `¿A qué lugar va la pregunta ${from}?`,
      label: `Lugar, del 1 al ${questions.length}`,
      initial: String(from),
      confirm: "Cambiar de lugar",
      maxLength: 3
    });
    const to = Number(answer);
    if (answer === null || to === from) {
      return;
    }
    if (!Number.isInteger(to) || to < 1 || to > questions.length) {
      toast.error(`Escribe un número del 1 al ${questions.length}.`);
      return;
    }
    const ids = questions.map(({ id }) => id).filter((id) => id !== question.id);
    ids.splice(to - 1, 0, question.id);
    if (await act.run(() => api.put<Quiz>(`/admin/quizzes/${quiz.id}/order`, { questionIds: ids }))) {
      toast.ok(`Ahora es la pregunta ${to}`);
      go(`pregunta-${question.id}`);
    }
  };
  const remove = async (question: QuestionEditor) => {
    const number = placeOf(question.id);
    const kept = published || quiz.attempts > 0;
    const sure = await confirmAction({
      title: `¿Quitar la pregunta ${number}?`,
      body: (
        <Stack gap={2}>
          {question.prompt ? <p className={styles.quote}>{question.prompt}</p> : null}
          <p>
            {kept
              ? "Ya no le va a salir a quien empiece el examen desde ahora. Los resultados de antes la siguen mostrando."
              : "Se borra y no se puede recuperar."}
          </p>
        </Stack>
      ),
      confirm: "Quitar pregunta",
      danger: true
    });
    if (sure && (await act.run(() => api.delete<Quiz>(`/admin/questions/${question.id}`)))) {
      toast.ok(`Quitaste la pregunta ${number}`);
      go(`pregunta-${questions[number]?.id ?? questions[number - 2]?.id}`, "agregar-pregunta");
    }
  };

  const adding = open === NEW && canEdit;
  // Con todo completo y sin publicar, lo que sigue es publicarlo: ese es el botón rojo.
  const nextIsPublish = status === "DRAFT" && questions.length > 0 && broken.length === 0;
  const busy = adding || questions.some((question) => question.id === open);
  const add = (
    <Button name="agregar-pregunta" variant={nextIsPublish ? "secondary" : "primary"} size={wide ? "md" : "lg"} wide icon={Plus} onClick={() => ask(NEW)}>
      Agregar pregunta
    </Button>
  );
  const paste = mode === "paste" ? <QuizPaste quiz={quiz} onClose={() => setMode(null)} change={change} /> : null;

  if (mode === "order") {
    return (
      <QuizOrder
        quiz={quiz}
        onClose={() => setMode(null)}
        onDone={(next) => {
          change(next);
          setMode(null);
        }}
      />
    );
  }
  if (questions.length === 0 && !adding) {
    return (
      <>
        <Empty
          icon={ListOrdered}
          title="Este examen todavía no tiene preguntas"
          action={
            canEdit ? (
              <Buttons stack>
                <Button variant="primary" icon={SquarePen} onClick={() => ask(NEW)}>
                  Escribir la primera
                </Button>
                <Button icon={ClipboardPaste} onClick={() => setMode("paste")}>
                  Pegar varias
                </Button>
              </Buttons>
            ) : null
          }
        >
          {canEdit ? "Escríbelas una por una, o pega las que ya tengas en un documento." : "Cuando las tenga, aquí las vas a ver."}
        </Empty>
        {paste}
      </>
    );
  }
  return (
    <Desk
      side={
        <Stack gap={4}>
          <QuizSummary quiz={quiz} />
          {canEdit && wide && !busy ? add : null}
        </Stack>
      }
    >
      <Section
        title={
          questions.length > 0 ? `${plural(questions.length, "pregunta", "preguntas")}, ${plural(pointsOf(questions), "punto", "puntos")} en total` : "Tu primera pregunta"
        }
        action={
          canEdit && !busy ? (
            <>
              <Button size="sm" icon={ClipboardPaste} onClick={() => setMode("paste")}>
                Pegar varias
              </Button>
              {questions.length > 1 ? (
                <Button size="sm" icon={ArrowUpDown} onClick={() => setMode("order")}>
                  Ordenar
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        {broken[0] && !busy ? (
          <Callout
            tone="warn"
            title={broken.length === 1 ? "A una pregunta le falta algo" : `A ${broken.length} preguntas les falta algo`}
            action={
              canEdit ? (
                <Button size="sm" onClick={() => ask(broken[0]?.id ?? "")}>
                  Corregir la {placeOf(broken[0].id)}
                </Button>
              ) : null
            }
          >
            {published ? "Mientras, no le salen a nadie." : "El examen no se puede publicar así."}
          </Callout>
        ) : null}
        <ol ref={box} className={styles.list} aria-label="Preguntas del examen">
          {questions.map((question, index) => {
            const editing = canEdit && question.id === open;
            return (
              <li key={question.id} className={cx(editing && styles.editing)}>
                {editing ? (
                  <QuestionForm
                    key={question.id}
                    quiz={quiz}
                    question={question}
                    start={draftOf(question)}
                    number={index + 1}
                    onSaved={(next) => saved(next, question.id, false)}
                    onClose={() => close(question.id)}
                  />
                ) : (
                  <QuestionRow
                    question={question}
                    number={index + 1}
                    {...(canEdit
                      ? {
                          edit: {
                            open: () => ask(question.id),
                            more: [
                              { label: "Duplicar", hint: "Para hacer otra parecida.", icon: Copy, onSelect: () => void duplicate(question) },
                              questions.length > 1 && { label: "Cambiar de lugar", icon: ArrowUpDown, onSelect: () => void place(question) },
                              isReady(question) && { label: "Ver cómo queda", icon: Eye, onSelect: () => onPreview(question.id) },
                              "line",
                              { label: "Quitar", icon: Trash2, danger: true, onSelect: () => void remove(question) }
                            ]
                          }
                        }
                      : {})}
                  />
                )}
              </li>
            );
          })}
          {adding ? (
            <li className={styles.editing}>
              <QuestionForm
                key={round}
                quiz={quiz}
                start={blankDraft(questions.at(-1)?.type ?? "SINGLE_CHOICE", questions.at(-1)?.topic ?? "")}
                number={questions.length + 1}
                onSaved={(next, another) => saved(next, undefined, another)}
                onClose={() => close(questions.at(-1)?.id ?? "")}
              />
            </li>
          ) : null}
        </ol>
        {canEdit && !wide && !busy ? (
          <div className={styles.dock} data-pinned>
            {add}
          </div>
        ) : null}
      </Section>
      {paste}
    </Desk>
  );
}
