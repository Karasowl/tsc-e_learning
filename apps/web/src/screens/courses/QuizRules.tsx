"use client";

/** Las reglas del examen. Cada una dice en una frase qué significa, y el resumen cambia mientras se escriben. */
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { QuizInput } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { useForm } from "@/lib/form";
import { percentText, plural } from "@/lib/format";
import { Card, Choice, Facts, Grid, NumberField, SaveBar, Section, Stack, Switch, TextArea, TextField, toast } from "@/ui";
import { FEEDBACK, isReady, timeInWords, type Quiz } from "./quiz-words";
import { Desk, QuizSummary } from "./QuizSummary";
import styles from "./quiz.module.css";

/** El porcentaje se puede borrar mientras se escribe otro. */
type Rules = Omit<Required<QuizInput>, "status" | "passingPercent"> & { passingPercent: number | null };
const rulesOf = ({ title, instructions, timeLimitMin, hideTimer, passingPercent, lockOnFail, maxAttempts, shuffle, questionsPerAttempt, feedback }: Quiz): Rules => ({
  title,
  instructions,
  timeLimitMin,
  hideTimer,
  passingPercent,
  lockOnFail,
  maxAttempts,
  shuffle,
  questionsPerAttempt,
  feedback
});

export function QuizRules({ quiz, change }: { quiz: Quiz; change: (quiz: Quiz) => void }) {
  return quiz.canEdit ? <RulesForm quiz={quiz} change={change} /> : <RulesFacts quiz={quiz} />;
}

function RulesForm({ quiz, change }: { quiz: Quiz; change: (quiz: Quiz) => void }) {
  const form = useForm(rulesOf(quiz));
  const [missing, setMissing] = useState(false);
  const save = useAction((changes: Partial<Rules>) => api.put<Quiz>(`/admin/quizzes/${quiz.id}`, changes), { inline: true });
  const { dirty, reset, values, set } = form;
  // Lo guardado puede volver un poco distinto, o cambiarlo otra persona mientras aquí no se toca nada.
  useEffect(() => {
    if (!dirty) {
      reset(rulesOf(quiz));
    }
  }, [quiz]);

  const submit = async () => {
    if (!values.title.trim() || values.passingPercent === null) {
      setMissing(true);
      return;
    }
    const { changes } = form;
    const saved = await save.run(changes);
    if (saved) {
      form.settle(changes);
      setMissing(false);
      change(saved);
      toast.ok(saved.status === "PUBLISHED" ? "Reglas guardadas. Valen para quien lo empiece desde ahora." : "Reglas guardadas");
    }
  };
  const total = quiz.questions.filter(isReady).length;
  return (
    <Desk pinned side={<QuizSummary quiz={quiz} rules={values} brief />}>
      <Stack gap={8}>
        <Section title="Tiempo">
          <Card>
            <Grid min={260} gap={5}>
              <NumberField
                label="Minutos para contestarlo"
                optional
                hint="Cuando se acaban, el examen se entrega solo con lo que lleve contestado. Vacío, no hay límite."
                suffix="min"
                max={600}
                decimals
                placeholder="Sin límite"
                {...form.field("timeLimitMin")}
                error={save.fields.timeLimitMin}
              />
              {values.timeLimitMin ? (
                <Switch
                  label="Enseñar el reloj"
                  hint="A mucha gente la pone nerviosa. Si lo apagas, solo se le avisa cuando le queda un minuto."
                  checked={!values.hideTimer}
                  onChange={(on) => set({ hideTimer: !on })}
                />
              ) : null}
            </Grid>
          </Card>
        </Section>

        <Section title="Para aprobar">
          <Card>
            <Stack gap={5}>
              <Grid min={260}>
                <NumberField
                  label="Con cuánto se aprueba"
                  hint="Lo mínimo que tiene que sacar."
                  suffix="%"
                  min={1}
                  max={100}
                  {...form.field("passingPercent")}
                  error={save.fields.passingPercent ?? (missing && values.passingPercent === null ? "Escribe con cuánto se aprueba." : undefined)}
                />
              </Grid>
              <Choice
                label="Si no aprueba"
                columns={2}
                value={values.lockOnFail ? "lock" : "retry"}
                onChange={(next) => set({ lockOnFail: next === "lock" })}
                options={[
                  {
                    value: "lock",
                    label: "Se cierra hasta que alguien lo refuerce",
                    hint: "Le avisa a quien responde por esa persona. Repasan juntos lo que falló y se le abre otro intento."
                  },
                  { value: "retry", label: "Lo puede volver a presentar", hint: "Por su cuenta, sin esperar a nadie." }
                ]}
              />
              {values.lockOnFail ? null : (
                <Grid min={260}>
                  <NumberField
                    label="Cuántas veces lo puede presentar"
                    optional
                    hint="Cuando se le acaban, alguien del equipo le abre otro intento. Vacío, las que quiera."
                    min={1}
                    max={50}
                    placeholder="Las que quiera"
                    {...form.field("maxAttempts")}
                    error={save.fields.maxAttempts}
                  />
                </Grid>
              )}
            </Stack>
          </Card>
        </Section>

        <Section title="Qué preguntas salen">
          <Card>
            <Grid min={260} gap={5}>
              <NumberField
                label="Cuántas le salen a cada quien"
                optional
                hint={`El examen tiene ${plural(total, "pregunta completa", "preguntas completas")}. Si pones menos, se escogen al azar y de todos los temas. Vacío, salen todas.`}
                min={1}
                max={500}
                placeholder="Todas"
                {...form.field("questionsPerAttempt")}
                error={save.fields.questionsPerAttempt}
              />
              <Switch
                label="Revolver las preguntas y sus opciones"
                hint="Cada quien las ve en otro orden, para que no se pasen las respuestas."
                checked={values.shuffle}
                onChange={(shuffle) => set({ shuffle })}
              />
            </Grid>
          </Card>
        </Section>

        <Section title="Al terminar">
          <Card>
            <Choice
              label="Qué se le enseña si se equivocó"
              value={values.feedback}
              onChange={(feedback) => set({ feedback })}
              options={(["TOPICS", "ERRORS", "FULL"] as const).map((value) => ({ value, ...FEEDBACK[value] }))}
            />
          </Card>
        </Section>

        <Section title="Nombre e indicaciones">
          <Card>
            <Stack gap={5}>
              <TextField
                label="Nombre del examen"
                maxLength={160}
                autoCapitalize="sentences"
                {...form.field("title")}
                error={save.fields.title ?? (missing && !values.title.trim() ? "Ponle un nombre." : undefined)}
              />
              <TextArea
                label="Indicaciones"
                optional
                hint="Las lee antes de empezar. Por ejemplo, qué necesita tener a la mano."
                rows={3}
                maxLength={5000}
                value={values.instructions ?? ""}
                onChange={(text) => set({ instructions: text || null })}
                error={save.fields.instructions}
              />
            </Stack>
          </Card>
        </Section>
      </Stack>
      <SaveBar
        dirty={dirty}
        busy={save.busy}
        problem={save.problem}
        onSave={() => void submit()}
        onDiscard={() => {
          form.reset();
          save.clear();
          setMissing(false);
        }}
        label="Guardar reglas"
      />
    </Desk>
  );
}

/** Para quien las consulta y no las cambia. */
function RulesFacts({ quiz }: { quiz: Quiz }) {
  const { instructions, timeLimitMin, passingPercent, lockOnFail, maxAttempts, shuffle, feedback, questions, questionsPerAttempt } = quiz;
  const total = questions.filter(isReady).length;
  const served = Math.min(questionsPerAttempt || total, total);
  return (
    <Desk side={<QuizSummary quiz={quiz} />}>
      <Card>
        <Stack gap={4}>
          <Facts
            items={[
              ["Tiempo", timeInWords(timeLimitMin).replace(/^./, (letter) => letter.toUpperCase())],
              ["Se aprueba con", percentText(passingPercent)],
              ["Si no aprueba", lockOnFail ? "Se cierra hasta que alguien lo refuerce" : maxAttempts ? `Lo puede presentar ${plural(maxAttempts, "vez", "veces")}` : "Lo puede volver a presentar"],
              ["Preguntas que salen", served < total ? `${served} de ${total}, al azar` : total > 1 ? `Las ${total}` : plural(total, "pregunta", "preguntas")],
              ["Orden", shuffle ? "Revuelto" : "El mismo para todos"],
              ["Al terminar se le enseña", FEEDBACK[feedback].label]
            ]}
          />
          {instructions ? (
            <p className={styles.instructions}>
              <small>Lo que lee antes de empezar</small>
              {instructions}
            </p>
          ) : null}
        </Stack>
      </Card>
    </Desk>
  );
}
