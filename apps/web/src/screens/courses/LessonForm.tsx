"use client";

/** Todo lo que lleva una clase: título, video, texto, documentos y minutos. */
import { useDeferredValue, useMemo } from "react";
import { Lightbulb } from "lucide-react";
import { plural } from "@/lib/format";
import { Callout, Card, NumberField, plainText, RichEditor, Section, Stack, TextField } from "@/ui";
import { TITLE_MAX } from "./course-words";
import { LessonClash } from "./LessonClash";
import { LessonDocuments } from "./LessonDocuments";
import { MINUTES_MAX, type LessonEditing } from "./lesson-editing";
import { LessonVideo } from "./LessonVideo";
import { uploadInline, useUploading } from "./uploads";
import styles from "./lesson-editor.module.css";

/** Lo que lee por minuto alguien sin prisa. */
const WORDS_A_MINUTE = 180;

function readingText(words: string): string {
  const minutes = Math.round(words.split(/\s+/).length / WORDS_A_MINUTE);
  return minutes > 0 ? `Leer el texto toma como ${plural(minutes, "minuto", "minutos")}.` : "Cuánto tarda en verla o leerla.";
}

export function LessonForm({
  editing,
  live,
  empty
}: {
  editing: LessonEditing;
  /** El curso está publicado. */
  live: boolean;
  /** Todavía no trae nada, o solo la guía con la que nació. */
  empty: boolean;
}) {
  const track = useUploading();
  const { lesson, form, round, clash } = editing;
  const { values, field } = form;
  // Contar palabras de un texto largo no debe estorbar al teclear.
  const body = useDeferredValue(values.body);
  const words = useMemo(() => plainText(body), [body]);
  return (
    <Stack gap={5}>
      {clash ? <LessonClash theirs={clash} onLook={editing.lookAtTheirs} onTheirs={editing.keepTheirs} onMine={editing.keepMine} /> : null}
      {live ? (
        <Callout tone={empty ? "warn" : "info"}>
          {empty ? "El curso está publicado y esta clase está vacía. Tu gente ya la ve así." : "El curso está publicado: lo que cambies lo ve tu gente de inmediato."}
        </Callout>
      ) : null}
      <TextField
        label="Título"
        maxLength={TITLE_MAX}
        {...field("title")}
        error={values.title.trim() ? undefined : "Escribe el título. Mientras esté vacío no se guarda."}
      />
      <div className={styles.room}>
        <div className={styles.form}>
          <div className={styles.video}>
            <LessonVideo editing={editing} track={track} />
          </div>
          <div className={styles.text}>
            <Section title="Texto">
              {empty && !live && words ? (
                <Callout icon={Lightbulb}>Trae una guía de qué poner. Escribe encima y borra lo que no aplique.</Callout>
              ) : null}
              <RichEditor
                key={round}
                label="Texto de la clase"
                placeholder="Escribe aquí, o pega el texto que ya tengas. También puedes pegar imágenes."
                {...field("body")}
                onImage={(file) => track(uploadInline(lesson.courseId, file))}
              />
            </Section>
          </div>
          <div className={styles.documents}>
            <LessonDocuments editing={editing} track={track} />
          </div>
          <div className={styles.minutes}>
            <Section title="Duración">
              <Card>
                <NumberField label="Minutos" optional decimals max={MINUTES_MAX} suffix="min" hint={readingText(words)} {...field("minutes")} />
              </Card>
            </Section>
          </div>
        </div>
      </div>
    </Stack>
  );
}
