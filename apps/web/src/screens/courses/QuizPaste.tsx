"use client";

/** Pegar muchas preguntas de un documento: primero se ve qué se entendió, y luego se agregan. */
import { useState } from "react";
import { Check, ClipboardCopy, TriangleAlert } from "lucide-react";
import { api } from "@/lib/api";
import type { BulkQuestions } from "@/lib/contract";
import { copyText } from "@/lib/copy";
import { useAction } from "@/lib/data";
import { plural } from "@/lib/format";
import { QUESTION_LABEL } from "@/parts/question";
import { Button, Callout, Dialog, Problem, Stack, TextArea, toast } from "@/ui";
import { isChoice, letterOf } from "./question-draft";
import { isReady, rightAnswers, type Quiz } from "./quiz-words";
import styles from "./quiz.module.css";

const EXAMPLE = `Tema: Control de accesos

1. ¿Quién autoriza la entrada de una visita?
a) El guardia
b) El residente *
c) Nadie

2. El gafete se devuelve al salir.
Respuesta: Verdadero

3. Toda visita entrega su ___ y recibe un ___.
Respuesta: identificación, gafete

4. ¿Con qué clave se pide apoyo por radio?
Respuesta: 10-78 / código 78
Explicación: Se usa solo en una emergencia.`;

type Found = BulkQuestions["questions"];

export function QuizPaste({ quiz, onClose, change }: { quiz: Quiz; onClose: () => void; change: (quiz: Quiz) => void }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const send = (dryRun: boolean) => api.post<BulkQuestions>(`/admin/quizzes/${quiz.id}/bulk`, { text, dryRun, unfinished: true });
  const read = useAction(() => send(true), { inline: true, onDone: (result) => setFound(result.questions) });
  const draft = quiz.status === "DRAFT";
  const list = found ?? [];
  const whole = list.filter(isReady).length;
  const broken = list.length - whole;
  const entering = draft ? list.length : whole;
  const add = useAction(() => send(false), {
    inline: true,
    onDone: ({ added, quiz: next }) => {
      if (added === entering) {
        toast.ok(added === 1 ? "Se agregó 1 pregunta" : `Se agregaron ${added} preguntas`);
      } else {
        toast.info(added === 0 ? "Todas esas ya estaban en el examen." : `Se agregaron ${added}. Las demás ya estaban en el examen.`);
      }
      if (next) {
        change(next);
      }
      onClose();
    }
  });

  if (found && list.length > 0) {
    return (
      <Dialog
        open
        size="large"
        dirty
        onClose={onClose}
        title={list.length === 1 ? "Se entendió 1 pregunta" : `Se entendieron ${list.length} preguntas`}
        lead="Revisa que cada una haya quedado con su respuesta correcta."
        footer={
          <>
            <Button onClick={() => setFound(null)} disabled={add.busy}>
              Regresar al texto
            </Button>
            {entering > 0 ? (
              <Button variant="primary" busy={add.busy} onClick={() => void add.run()}>
                {entering === list.length ? `Agregar ${plural(entering, "pregunta", "preguntas")}` : `Agregar las ${entering} completas`}
              </Button>
            ) : null}
          </>
        }
      >
        <Stack gap={4}>
          <Problem of={add.problem} />
          {broken > 0 ? (
            <Callout tone="warn" title={broken === 1 ? "A una le falta algo" : `A ${broken} les falta algo`}>
              {draft
                ? "Se agregan de todos modos y quedan marcadas en la lista, para que las corrijas ahí."
                : "El examen ya está publicado, así que solo entran las completas. Corrige el texto o escríbelas después a mano."}
            </Callout>
          ) : null}
          <ol className={styles.found}>
            {list
              .map((question, index) => ({ question, number: index + 1 }))
              // Lo que hay que corregir va primero: entre veinte no se encuentra.
              .sort((a, b) => Number(isReady(a.question)) - Number(isReady(b.question)))
              .map(({ question, number }) => (
                <FoundQuestion key={number} question={question} number={number} />
              ))}
          </ol>
        </Stack>
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      size="large"
      dirty={text.trim() !== ""}
      onClose={onClose}
      title="Pegar varias preguntas"
      lead="Cópialas de tu documento y pégalas aquí. Antes de agregarlas vas a ver qué se entendió."
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" busy={read.busy} disabled={!text.trim()} onClick={() => void read.run()}>
            Revisar preguntas
          </Button>
        </>
      }
    >
      <div className={styles.paste}>
        <Stack gap={3}>
          <Problem of={read.problem} />
          {found ? (
            <Callout tone="warn" title="No se encontró ninguna pregunta">
              Compara tu texto con el ejemplo. Lo más importante es que cada pregunta empiece con su número o en su propio renglón.
            </Callout>
          ) : null}
          <TextArea label="Tus preguntas" rows={10} maxLength={100_000} autoFocus value={text} onChange={setText} />
        </Stack>
        <div className={styles.how}>
          <h3>Cómo escribirlas</h3>
          <pre>{EXAMPLE}</pre>
          <Button size="sm" icon={ClipboardCopy} onClick={() => void copyText(EXAMPLE, "Ejemplo copiado")}>
            Copiar ejemplo
          </Button>
          <ul>
            <li>La correcta lleva un asterisco, o se dice abajo: Respuesta: b.</li>
            <li>El tema vale para todas las que siguen, hasta que pongas otro.</li>
            <li>Todas entran con 1 punto. Las de relacionar y las de ordenar pasos se hacen una por una.</li>
          </ul>
        </div>
      </div>
    </Dialog>
  );
}

/** Lo que se entendió, con todas sus opciones: si la correcta quedó mal, aquí se nota. */
function FoundQuestion({ question, number }: { question: Found[number]; number: number }) {
  const { type, prompt, topic, problem, explanation } = question;
  const options = question.options.map(({ label, correct = false, match = null }, index) => ({ id: String(index), label, correct, match }));
  const lines = isChoice(type) || type === "TRUE_FALSE" ? options : rightAnswers({ type, prompt, options }).map((label) => ({ label, correct: true }));
  return (
    <li>
      <span className={styles.number}>{number}</span>
      <div className={styles.what}>
        <strong>{prompt || "No se encontró la pregunta"}</strong>
        <ul className={styles.detail}>
          {lines.map(({ label, correct }, index) => (
            <li key={index} className={correct ? styles.right : styles.other}>
              {correct ? <Check aria-label="Correcta" /> : <span aria-hidden>{letterOf(index)}</span>}
              {label || "Vacía"}
            </li>
          ))}
        </ul>
        {problem ? (
          <span className={styles.problem}>
            <TriangleAlert aria-hidden />
            {problem}
          </span>
        ) : null}
        <small>{[QUESTION_LABEL[type], topic, explanation && "Con explicación"].filter(Boolean).join(" · ")}</small>
      </div>
    </li>
  );
}
