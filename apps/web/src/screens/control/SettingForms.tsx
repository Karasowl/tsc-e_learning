"use client";

/** Un formulario por cada ajuste. El semáforo va aparte porque trae su muestra. */
import type { OrgSettings } from "@/lib/contract";
import { Card, Chips, Choice, Grid, NumberField, SelectField, Soft, Stack, Strong, Switch, TextField } from "@/ui";
import { SupportButton, supportName } from "../account/Support";
import { hourText } from "./quiet";
import { SettingDialog } from "./SettingDialog";
import { beforeText, type SettingKey } from "./settings-words";
import styles from "./settings.module.css";

type SettingProps<K extends SettingKey> = { value: OrgSettings[K]; onClose: () => void; onSaved: (settings: OrgSettings) => void };

export const ExamSetting = (props: SettingProps<"exam">) => (
  <SettingDialog
    section="exam"
    changes="Las reglas con las que nace cada examen que se cree desde ahora."
    keeps="Los exámenes que ya existen y los que alguien ya empezó. Las reglas de cada uno se cambian en su curso."
    {...props}
  >
    {(form, errors) => (
      <>
        <Grid min={200} gap={4}>
          <NumberField label="Con cuánto se aprueba" suffix="%" min={1} max={100} {...form.field("passingPercent")} error={errors.passingPercent} />
          <NumberField label="Tiempo para contestarlo" suffix="minutos" min={1} max={240} {...form.field("timeLimitMin")} error={errors.timeLimitMin} />
        </Grid>
        <Choice
          label="Si no aprueba"
          value={form.values.lockOnFail ? "lock" : "retry"}
          onChange={(next) => form.set({ lockOnFail: next === "lock" })}
          options={[
            { value: "lock", label: "Se cierra hasta que alguien lo refuerce", hint: "Repasan juntos lo que falló y se le abre otro intento." },
            { value: "retry", label: "Lo puede volver a presentar", hint: "Por su cuenta, hasta que se le acaben los intentos." }
          ]}
        />
        {form.values.lockOnFail ? null : (
          <NumberField label="Cuántas veces lo puede presentar" suffix="intentos" min={1} max={50} {...form.field("maxAttempts")} error={errors.maxAttempts} />
        )}
      </>
    )}
  </SettingDialog>
);

/** Los que se usan de costumbre. Si hay guardado otro, también sale. */
const REMIND = [30, 15, 10, 7, 5, 3, 2, 1, 0];
const REMIND_MAX = 5;

export const DeadlinesSetting = (props: SettingProps<"deadlines">) => (
  <SettingDialog
    section="deadlines"
    changes="El plazo, en los cursos que se creen desde ahora. Los recordatorios, para toda la gente desde el siguiente."
    keeps="La fecha límite de lo que ya está asignado y el plazo de los cursos que ya existen."
    {...props}
  >
    {(form, errors) => {
      const chosen = form.values.remindDaysBefore;
      const days = [...new Set([...REMIND, ...chosen])].sort((a, b) => b - a);
      return (
        <>
          <NumberField
            label="Días para terminar un curso nuevo"
            hint="Cuentan desde que se le asigna a cada persona. En cada curso se puede poner otro."
            suffix="días"
            min={1}
            max={365}
            {...form.field("defaultDueDays")}
            error={errors.defaultDueDays}
          />
          <Chips
            label="Cuándo se le recuerda que se acerca su fecha"
            hint={chosen.length === 0 ? "Sin ninguno, a nadie se le recuerda." : chosen.length >= REMIND_MAX ? `Ya son ${REMIND_MAX}, que es lo máximo. Quita uno para poner otro.` : `Escoge hasta ${REMIND_MAX}.`}
            value={chosen.map(String)}
            onChange={(next) => form.set({ remindDaysBefore: next.map(Number).sort((a, b) => b - a) })}
            options={days.map((day) => ({
              value: String(day),
              label: beforeText(day).replace(/^e/, "E"),
              disabled: chosen.length >= REMIND_MAX && !chosen.includes(day)
            }))}
            error={errors.remindDaysBefore}
          />
        </>
      );
    }}
  </SettingDialog>
);

export const CertificatesSetting = (props: SettingProps<"certificates">) => (
  <SettingDialog
    section="certificates"
    changes="El aviso, desde hoy para toda la gente. La calificación, en cada hoja que se baje o se imprima desde ahora, aunque la constancia sea de antes."
    keeps="Los papeles que ya se imprimieron, los folios y las fechas en que vencen."
    {...props}
  >
    {(form, errors) => (
      <>
        <NumberField
          label="Con cuánta anticipación se avisa que vencen"
          hint="Desde ese día la persona ya puede renovarla."
          suffix="días"
          min={1}
          max={180}
          {...form.field("expiringDays")}
          error={errors.expiringDays}
        />
        <Switch label="Poner la calificación en la hoja" hint="Apágalo si no quieres que el cliente la vea." checked={form.values.showScore} onChange={(showScore) => form.set({ showScore })} />
      </>
    )}
  </SettingDialog>
);

export const SurveysSetting = (props: SettingProps<"surveys">) => (
  <SettingDialog
    section="surveys"
    changes="Lo que se pregunta y lo que se ve, desde este momento."
    keeps="Lo que la gente ya contestó. Si la apagas y la vuelves a encender, ahí sigue."
    {...props}
  >
    {(form, errors) => (
      <>
        <Switch
          label="Preguntar cómo da el curso su instructor"
          hint="Sale al terminar un examen y se puede saltar."
          checked={form.values.enabled}
          onChange={(enabled) => form.set({ enabled })}
        />
        {form.values.enabled ? (
          <Grid min={200} gap={4}>
            <NumberField label="Preguntas cada vez" suffix="de 1 a 5" min={1} max={5} {...form.field("questionsPerSurvey")} error={errors.questionsPerSurvey} />
            <NumberField
              label="Descanso entre una y otra"
              hint={form.values.everyDays === 0 ? "Con cero, sale en cada examen." : "Para no cansar a la misma persona."}
              suffix="días"
              max={365}
              {...form.field("everyDays")}
              error={errors.everyDays}
            />
          </Grid>
        ) : null}
        <NumberField
          label="Respuestas para ver un resultado"
          hint="Con muy pocas se adivinaría quién contestó."
          suffix="respuestas"
          min={1}
          max={20}
          {...form.field("minResponses")}
          error={errors.minResponses}
        />
      </>
    )}
  </SettingDialog>
);

const HOURS = Array.from({ length: 24 }, (_, hour) => ({ value: String(hour), label: hourText(hour) }));

export const QuietSetting = (props: SettingProps<"quietHours">) => (
  <SettingDialog
    section="quietHours"
    changes="Los avisos que lleguen en esas horas. Se ven al abrir la app y el teléfono suena cuando termina el descanso."
    keeps="Los avisos que ya sonaron. Los exámenes se pueden presentar a cualquier hora."
    stop={({ enabled, from, to }) => enabled && from === to}
    {...props}
  >
    {({ values: { enabled, from, to }, set }, errors) => (
      <>
        <Switch label="Que no suene el teléfono mientras la gente descansa" checked={enabled} onChange={(next) => set({ enabled: next })} />
        {enabled ? (
          <Grid min={180} gap={4}>
            <SelectField label="Desde las" value={String(from)} options={HOURS} onChange={(hour) => set({ from: Number(hour) })} error={errors.from} />
            <SelectField
              label="Hasta las"
              value={String(to)}
              options={HOURS}
              onChange={(hour) => set({ to: Number(hour) })}
              error={errors.to ?? (from === to ? "Escoge otra hora, o apágalo si no quieres descanso." : undefined)}
            />
          </Grid>
        ) : null}
      </>
    )}
  </SettingDialog>
);

export const SupportSetting = (props: SettingProps<"support">) => (
  <SettingDialog
    section="support"
    changes="Desde este momento lo ve quien no puede entrar a su cuenta y quien pregunta por una constancia revocada."
    keeps="Los mensajes que la gente ya mandó al contacto anterior."
    {...props}
  >
    {(form, errors) => {
      const { name, whatsapp, email } = form.values;
      const digits = whatsapp.replace(/\D/g, "");
      const support = { name: name.trim(), whatsapp: digits.length >= 10 ? digits : "", email: email.includes("@") ? email.trim() : "" };
      return (
        <>
          <TextField label="A quién le va a escribir" placeholder="Capital humano de TSC" maxLength={80} {...form.field("name")} error={errors.name} />
          <Grid min={200} gap={4}>
            <TextField label="WhatsApp" type="tel" inputMode="tel" placeholder="722 000 0000" optional maxLength={40} {...form.field("whatsapp")} error={errors.whatsapp} />
            <TextField label="Correo" type="email" inputMode="email" autoCapitalize="none" placeholder="nombre@empresa.com" optional maxLength={120} {...form.field("email")} error={errors.email} />
          </Grid>
          <Card tone="sunken">
            <Stack gap={3}>
              <Soft small>Así lo ve quien no puede entrar. Toca el botón para probar que llega bien.</Soft>
              <div className={styles.help}>
                <p>Pídele tu enlace a tu supervisor o a {supportName(support)}.</p>
                {support.whatsapp || support.email ? (
                  <SupportButton support={support} label="Pedir mi enlace por WhatsApp" message="Hola. Es una prueba del contacto de ayuda." variant="secondary" />
                ) : (
                  <Strong>Sin WhatsApp ni correo no va a tener dónde escribir.</Strong>
                )}
              </div>
            </Stack>
          </Card>
        </>
      );
    }}
  </SettingDialog>
);

