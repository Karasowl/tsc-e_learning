"use client";

/** Las preguntas que a veces salen al terminar un examen, para evaluar a quien dio el curso. */
import { useRef } from "react";
import { MessageSquareText, Plus, Settings, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { OrgSettings, SurveyQuestion, SurveyQuestionInput, SurveyQuestionKind } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { useForm } from "@/lib/form";
import { plural } from "@/lib/format";
import { isSuperAdmin, useMe } from "@/lib/session";
import { Button, Callout, Card, IconButton, Loaded, SaveBar, Section, SelectField, Stack, Switch, TextArea } from "@/ui";
import styles from "./staff.module.css";

const KINDS: Array<{ value: SurveyQuestionKind; label: string }> = [
  { value: "RATING", label: "Del 1 al 5" },
  { value: "YES_NO", label: "Sí o no" },
  { value: "TEXT", label: "Con sus palabras" }
];

export function SurveyQuestions() {
  const questions = useApi<SurveyQuestion[]>("/surveys/questions");
  const settings = useApi<OrgSettings>("/settings");
  return (
    <Stack gap={5}>
      {settings.data ? <WhenTheyShow of={settings.data.surveys} /> : null}
      <Loaded of={questions}>{(items) => <Editor saved={items} onSaved={questions.set} />}</Loaded>
    </Stack>
  );
}

/** Cada cuánto y cuántas. Eso se decide en los ajustes de la plataforma. */
function WhenTheyShow({ of: { enabled, everyDays, questionsPerSurvey, minResponses } }: { of: OrgSettings["surveys"] }) {
  const me = useMe();
  const action = isSuperAdmin(me) ? (
    <Button size="sm" icon={Settings} href="/gestion/ajustes">
      Cambiar en Ajustes
    </Button>
  ) : null;
  return enabled ? (
    <Callout action={action}>
      A cada quien le salen {plural(questionsPerSurvey, "pregunta", "preguntas")} al terminar un examen, máximo una vez cada{" "}
      {plural(everyDays, "día", "días")}. Se pueden saltar. Los resultados se ven desde {plural(minResponses, "respuesta", "respuestas")}, sin decir de quién son.
    </Callout>
  ) : (
    <Callout tone="warn" title="La evaluación está apagada" action={action}>
      Nadie está viendo estas preguntas. Puedes dejarlas listas para cuando se encienda.
    </Callout>
  );
}

/** Las nuevas todavía no tienen identificador: `key` las distingue mientras se escriben. */
type Draft = SurveyQuestionInput & { key: string };
const drafts = (items: SurveyQuestion[]): { items: Draft[] } => ({ items: items.map((item) => ({ ...item, key: item.id })) });

function Editor({ saved, onSaved }: { saved: SurveyQuestion[]; onSaved: (next: SurveyQuestion[]) => void }) {
  const form = useForm(drafts(saved));
  const { items } = form.values;
  const added = useRef(0);
  const save = useAction(
    () => api.put<SurveyQuestion[]>("/surveys/questions", { items: items.map(({ key: _key, ...item }) => item) }),
    {
      inline: true,
      ok: "Preguntas guardadas.",
      onDone: (next) => {
        form.reset(drafts(next));
        onSaved(next);
        refresh("/surveys/summary");
      }
    }
  );
  const change = (key: string, patch: Partial<Draft>) => form.set({ items: items.map((item) => (item.key === key ? { ...item, ...patch } : item)) });
  const add = () => {
    added.current += 1;
    form.set({ items: [...items, { key: `nueva-${added.current}`, prompt: "", kind: "RATING", active: true }] });
  };
  const active = items.filter((item) => item.active).length;
  return (
    <Section title="Preguntas" count={active} lead="Van rotando: entre todos los colaboradores las contestan todas.">
      {items.length > 0 ? (
        <Card flush>
          {items.map((item, index) => (
            <div key={item.key} className={styles.question} role="group" aria-label={`Pregunta ${index + 1}`}>
              <TextArea
                label="Pregunta"
                rows={1}
                value={item.prompt}
                onChange={(prompt) => change(item.key, { prompt })}
                maxLength={200}
                autoFocus={!item.id}
                error={save.fields[`items.${index}.prompt`]}
              />
              <SelectField label="Se contesta" value={item.kind} onChange={(kind) => change(item.key, { kind })} options={KINDS} />
              <div className={styles.questionFoot}>
                <Switch label="En uso" checked={item.active} onChange={(next) => change(item.key, { active: next })} />
                <IconButton
                  icon={Trash2}
                  label={`Quitar la pregunta ${index + 1}`}
                  onClick={() => form.set({ items: items.filter((other) => other.key !== item.key) })}
                />
              </div>
            </div>
          ))}
        </Card>
      ) : null}
      {active === 0 ? (
        <Callout tone="warn" icon={MessageSquareText}>
          Sin ninguna pregunta en uso no se evalúa a nadie.
        </Callout>
      ) : null}
      <Button icon={Plus} onClick={add}>
        Agregar pregunta
      </Button>
      <SaveBar
        dirty={form.dirty}
        busy={save.busy}
        problem={save.problem}
        label="Guardar preguntas"
        onSave={() => void save.run()}
        onDiscard={() => {
          form.reset();
          save.clear();
        }}
      />
    </Section>
  );
}
