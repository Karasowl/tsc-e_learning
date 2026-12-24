"use client";

/** Cómo le explicó quien lo capacitó. Va después del resultado, es corta y se puede no contestar. */
import { useId } from "react";
import { Star } from "lucide-react";
import { api } from "@/lib/api";
import type { SurveyForm, SurveyInput, SurveyQuestion } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { plural } from "@/lib/format";
import { Button, Buttons, Callout, Card, Chips, cx, Field, Problem, Section, Stack, TextArea } from "@/ui";
import styles from "./result.module.css";

type Reply = { value?: number; text?: string };
/** Lo que lleva contestado, por pregunta. */
export type Replies = Record<string, Reply>;

type FillProps = { replies: Replies; onReplies: (replies: Replies) => void; onDone: (answered: boolean) => void };

/** `form` es null cuando ya la mandó: queda el agradecimiento. */
export function Survey({ form, ...fill }: FillProps & { form: SurveyForm | null }) {
  return form ? (
    <Questions form={form} {...fill} />
  ) : (
    <div role="status">
      <Callout tone="ok" title="Gracias por contestar">
        Con lo que dicen todos, TSC mejora cómo capacita.
      </Callout>
    </div>
  );
}

function Questions({ form, replies, onReplies, onDone }: FillProps & { form: SurveyForm }) {
  const answers = Object.entries(replies)
    .filter(([, { value, text }]) => value !== undefined || text?.trim())
    .map(([questionId, reply]) => ({ questionId, ...reply }));
  const send = useAction((list: SurveyInput["answers"]) => api.post("/surveys/responses", { attemptId: form.attemptId, answers: list }).then(() => list.length > 0), {
    inline: true,
    onDone
  });
  return (
    <Section
      title={`¿Cómo te explicó ${form.instructorName}?`}
      lead={`${plural(form.questions.length, "pregunta", "preguntas")}. No se sabe quién contestó y no cambia tu calificación.`}
    >
      <Card>
        <Stack gap={5}>
          {form.questions.map((question) => (
            <Question
              key={question.id}
              question={question}
              reply={replies[question.id] ?? {}}
              onChange={(reply) => onReplies({ ...replies, [question.id]: reply })}
            />
          ))}
          <Problem of={send.problem} />
          <Buttons>
            <Button disabled={answers.length === 0} busy={send.busy} onClick={() => void send.run(answers)}>
              Enviar mis respuestas
            </Button>
            <Button variant="quiet" disabled={send.busy} onClick={() => void send.run([])}>
              Ahora no
            </Button>
          </Buttons>
        </Stack>
      </Card>
    </Section>
  );
}

function Question({ question: { prompt, kind }, reply, onChange }: { question: SurveyQuestion; reply: Reply; onChange: (reply: Reply) => void }) {
  if (kind === "TEXT") {
    return <TextArea label={prompt} rows={3} maxLength={1000} value={reply.text ?? ""} onChange={(text) => onChange({ text })} optional />;
  }
  if (kind === "YES_NO") {
    return (
      <Chips
        label={prompt}
        single
        value={reply.value === undefined ? [] : [reply.value === 1 ? "yes" : "no"]}
        onChange={([picked]) => onChange({ value: picked === "yes" ? 1 : 0 })}
        options={[
          { value: "yes", label: "Sí" },
          { value: "no", label: "No" }
        ]}
      />
    );
  }
  return <Stars prompt={prompt} value={reply.value ?? 0} onChange={(value) => onChange({ value })} />;
}

/** Del 1 al 5, con estrellas que se tocan. */
function Stars({ prompt, value, onChange }: { prompt: string; value: number; onChange: (value: number) => void }) {
  const name = useId();
  return (
    <Field label={prompt} group>
      {() => (
        <div className={styles.rating}>
          <div className={styles.stars}>
            {[1, 2, 3, 4, 5].map((star) => (
              <label key={star} className={cx(star <= value && styles.starOn)}>
                <input type="radio" className="sr-only" name={name} checked={star === value} onChange={() => onChange(star)} aria-label={`${star} de 5`} />
                <Star aria-hidden />
              </label>
            ))}
          </div>
          <p className={styles.ends}>
            <span>Poco</span>
            <span>Mucho</span>
          </p>
        </div>
      )}
    </Field>
  );
}
