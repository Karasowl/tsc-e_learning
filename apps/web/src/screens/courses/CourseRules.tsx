"use client";

/** Para quién es, en cuánto tiempo, qué más pide y cada cuánto se renueva. */
import { api } from "@/lib/api";
import type { CourseEditor } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { listText, plural } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Card, Choice, confirmAction, Facts, NumberField, Section, Stack, Switch } from "@/ui";
import { CourseAudience } from "./CourseAudience";
import { CoursePrerequisites } from "./CoursePrerequisites";
import { LIMITS, SLOW, type CourseEditing } from "./course-editing";
import { AUDIENCE, SURVEY } from "./course-words";

export function CourseRules({ editing }: { editing: CourseEditing }) {
  return editing.course.canEdit ? <RulesForm editing={editing} /> : <RulesFacts course={editing.course} />;
}

function RulesForm({ editing }: { editing: CourseEditing }) {
  const me = useMe();
  const { form } = editing;
  const { values, set, field } = form;
  // Nadie apaga su propia evaluación.
  const judged = editing.course.teacher?.id === me.id && !can(me, "INSTRUCTORS_MANAGE");
  return (
    <Stack gap={8}>
      <CourseAudience editing={editing} />
      <Section title="Para acreditarlo">
        <Card>
          <Stack gap={5}>
            <NumberField
              label="Días para terminarlo"
              optional
              hint="Cuentan desde que se le asigna. Vacío, no tiene fecha límite."
              suffix="días"
              placeholder="Sin límite"
              {...LIMITS.defaultDueDays}
              {...field("defaultDueDays")}
            />
            <OnSite editing={editing} />
          </Stack>
        </Card>
      </Section>
      <CoursePrerequisites editing={editing} />
      <Section title="Constancia">
        <Card>
          <Stack gap={5}>
            <Switch
              label="Da constancia al acreditarlo"
              hint="Con folio y código para comprobar que es de TSC."
              checked={values.certificateEnabled}
              onChange={(certificateEnabled) => set({ certificateEnabled })}
            />
            <NumberField
              label="Cada cuántos meses se renueva"
              optional
              hint="Antes de que caduque le avisamos para que lo vuelva a tomar. Vacío, no caduca."
              suffix="meses"
              placeholder="No caduca"
              {...LIMITS.certificateValidityMonths}
              {...field("certificateValidityMonths")}
            />
          </Stack>
        </Card>
      </Section>
      <Section
        title="Encuesta al terminar"
        lead={`Le pregunta cómo estuvo el curso y quien lo dio. Nadie ve quién contestó.${judged ? " Como tú lo impartes, esto lo decide la administración." : ""}`}
      >
        <Choice label="Encuesta al terminar" hideLabel options={SURVEY} columns={3} disabled={judged} {...field("surveyMode")} />
      </Section>
    </Stack>
  );
}

/** Quitarla puede acreditar en ese momento a quien solo le faltaba eso. */
function OnSite({ editing: { course, path, act, busy } }: { editing: CourseEditing }) {
  const change = useAction(async (requiresSession: boolean) => {
    const sure =
      course.status !== "PUBLISHED" ||
      (await confirmAction({
        title: requiresSession ? `¿Pedir capacitación en sitio en ${course.title}?` : `¿Dejar de pedir la capacitación en sitio en ${course.title}?`,
        body: requiresSession
          ? "Quien no lo ha acreditado ya no puede presentar el examen hasta que registren que la tomó. A quien ya lo acreditó no se le quita nada."
          : "A quien esperaba por eso se le abre el examen. Si solo le faltaba la capacitación, queda acreditado en ese momento.",
        confirm: requiresSession ? "Pedir capacitación" : "Dejar de pedirla"
      }));
    return sure ? act(() => api.put<CourseEditor>(path, { requiresSession }, SLOW)) : undefined;
  });
  return (
    <Switch
      label="Pide una capacitación en sitio"
      hint="Alguien del equipo la da en persona. El examen se abre cuando registran que la tomó."
      checked={course.requiresSession}
      disabled={busy || change.busy}
      onChange={(on) => void change.run(on)}
    />
  );
}

const RulesFacts = ({ course }: { course: CourseEditor }) => (
  <Card>
    <Facts
      items={[
        ["Para quién es", AUDIENCE[course.audience].label],
        course.services.length > 0 && ["Servicios que lo piden", listText(course.services.map((service) => service.name), 20)],
        ["Plazo", course.defaultDueDays ? plural(course.defaultDueDays, "día", "días") : "Sin fecha límite"],
        ["Capacitación en sitio", course.requiresSession ? "Sí, antes del examen" : "No la pide"],
        course.prerequisites.length > 0 && ["Se pide antes", listText(course.prerequisites.map((item) => item.title), 10)],
        ["Constancia", course.certificateEnabled ? "Sí, al acreditarlo" : "No da constancia"],
        ["Se renueva", course.certificateValidityMonths ? `Cada ${plural(course.certificateValidityMonths, "mes", "meses")}` : "No caduca"],
        ["Encuesta al terminar", SURVEY.find((option) => option.value === course.surveyMode)?.label]
      ]}
    />
  </Card>
);
