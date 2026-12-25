"use client";

/** Cómo se presenta el curso, quién lo da, qué dice su constancia, y archivarlo o eliminarlo. */
import type { CertificateTemplate, CourseEditor } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateLong, hoursText, numberText } from "@/lib/format";
import { Card, DateField, Facts, Field, Grid, NumberField, RichEditor, RichText, Section, SelectField, Stack, TagsField, TextArea, TextField } from "@/ui";
import { PART } from "./CourseChecklist";
import { CourseCoverField } from "./CourseCoverField";
import { CourseSigners, signersText } from "./CourseSigners";
import { CourseTeacher } from "./CourseTeacher";
import type { CourseActions } from "./course-actions";
import { LIMITS, type CourseEditing } from "./course-editing";
import { TITLE_MAX } from "./course-words";
import { CourseLife } from "./CourseLife";
import { ServiceLineField } from "./ServiceLineField";
import { uploadInline, useUploading } from "./uploads";
import styles from "./course-tabs.module.css";

export function CourseSettings({ editing, actions }: { editing: CourseEditing; actions: CourseActions }) {
  const { course } = editing;
  return (
    <Stack gap={8}>
      {course.canEdit ? <SettingsForm editing={editing} /> : <SettingsFacts course={course} />}
      <CourseLife course={course} actions={actions} />
    </Stack>
  );
}

function SettingsForm({ editing }: { editing: CourseEditing }) {
  const track = useUploading();
  const { course, form, round } = editing;
  const { values, field } = form;
  const orders = course.kind === "SITE_ORDERS";
  return (
    <>
      <CourseCoverField editing={editing} />
      <Section title="De qué trata">
        <Card>
          <Stack gap={5}>
            <TextField
              label="Nombre"
              maxLength={TITLE_MAX}
              {...field("title")}
              error={values.title.trim() ? undefined : "Escribe el nombre. Mientras esté vacío no se guarda."}
            />
            <div id={PART.excerpt}>
              <TextArea label="De qué trata, en una frase" optional hint="Es lo primero que se lee antes de abrirlo." rows={2} maxLength={400} {...field("excerpt")} />
            </div>
            <ServiceLineField {...field("serviceLine")} />
            <TagsField
              label="Qué van a aprender"
              optional
              hint="Escribe uno y toca Enter para poner otro."
              placeholder="Identificar un gafete vencido"
              maxLength={300}
              {...field("objectives")}
            />
            <Field label="Descripción completa" optional group>
              {() => (
                <RichEditor
                  key={round}
                  label="Descripción completa"
                  placeholder="Lo que convenga explicar antes de empezar."
                  {...field("description")}
                  onImage={(file) => track(uploadInline(course.id, file))}
                />
              )}
            </Field>
          </Stack>
        </Card>
      </Section>
      <CourseTeacher editing={editing} />
      <Section id={PART.certificate} title="Qué dice su constancia" {...(values.certificateEnabled ? {} : { lead: "Ahora no da constancia. Se prende en Reglas." })}>
        <Card>
          <Grid min={220} gap={4}>
            <NumberField label="Horas" optional hint="Las que salen impresas." suffix="horas" decimals {...LIMITS.certificateHours} {...field("certificateHours")} />
            <Template {...field("certificateTemplateId")} />
          </Grid>
        </Card>
      </Section>
      {values.certificateEnabled ? <CourseSigners editing={editing} /> : null}
      <Section title="Visto bueno" lead={orders ? "Quién de parte del cliente las aprobó. Sale en las consignas." : "Quién aprobó el contenido, si alguien lo hizo. Sale en el curso."}>
        <Card>
          <Grid min={220} gap={4}>
            <TextField label="Quién" optional maxLength={120} autoCapitalize="words" {...field("approvedByName")} />
            <DateField label="Cuándo" optional {...field("approvedAt")} />
          </Grid>
        </Card>
      </Section>
    </>
  );
}

function Template({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { data = [] } = useApi<CertificateTemplate[]>("/certificate-templates");
  return (
    <SelectField
      label="Diseño"
      hint="Los arma la administración."
      empty="El de siempre"
      value={value}
      onChange={onChange}
      options={data.map((template) => ({ value: template.id, label: template.name }))}
    />
  );
}

function SettingsFacts({ course }: { course: CourseEditor }) {
  const templates = useApi<CertificateTemplate[]>(course.certificateTemplateId ? "/certificate-templates" : null);
  const template = templates.data?.find((item) => item.id === course.certificateTemplateId);
  const approved = [course.approvedByName, course.approvedAt ? dateLong(course.approvedAt) : null].filter(Boolean).join(", ");
  return (
    <>
      <Card>
        <Stack gap={3}>
          {course.excerpt ? <p>{course.excerpt}</p> : null}
          <Facts
            items={[
              ["Tipo de servicio", course.serviceLine],
              ["Instructor", course.teacher?.name ?? "Todavía no tiene"],
              ["Horas en su constancia", course.certificateHours ? hoursText(course.certificateHours) : null],
              ["Diseño de su constancia", template?.name ?? (course.certificateEnabled ? "El de siempre" : null)],
              ["Firman su constancia", course.certificateEnabled ? signersText(course) : null],
              ["Visto bueno", approved],
              ["Versión", numberText(course.version)]
            ]}
          />
        </Stack>
      </Card>
      {course.objectives.length > 0 ? (
        <Section title="Qué van a aprender">
          <Card>
            <ul className={styles.goals}>
              {course.objectives.map((goal) => (
                <li key={goal}>{goal}</li>
              ))}
            </ul>
          </Card>
        </Section>
      ) : null}
      {course.description ? (
        <Section title="Descripción completa">
          <RichText html={course.description} compact />
        </Section>
      ) : null}
    </>
  );
}
