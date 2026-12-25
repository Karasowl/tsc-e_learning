"use client";

/** El video de la clase: un enlace, o un archivo que se sube. */
import { useState } from "react";
import { Link2, Trash2, Upload } from "lucide-react";
import type { LessonEditor as Lesson } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { sizeText } from "@/lib/format";
import { ACCEPT, Button, Buttons, Card, confirmAction, FileButton, FileDrop, Problem, Section, Soft, Stack, TextField, VideoPlayer } from "@/ui";
import type { LessonEditing } from "./lesson-editing";
import type { Track } from "./uploads";
import { UploadProgress } from "./UploadProgress";
import { useBigUpload } from "./useBigUpload";

type Props = { editing: LessonEditing };

export function LessonVideo({ editing, track }: Props & { track: Track }) {
  const { lesson, change } = editing;
  const { upload, send, cancel } = useBigUpload(track);
  const put = useAction(
    // Se sube al curso y luego se liga a la clase: sin lo segundo no lo vería nadie.
    (file: File) => send(file, { courseId: lesson.courseId, place: ({ id }) => change({ videoAssetId: id }) }),
    { inline: true }
  );
  const pick = ([file]: File[]) => {
    if (file) {
      void put.run(file);
    }
  };
  return (
    <Section title="Video">
      <Card>
        {upload ? (
          <UploadProgress of={upload} onCancel={cancel} />
        ) : (
          <Stack gap={4}>
            {lesson.video ? (
              <Current editing={editing} video={lesson.video} onFiles={pick} busy={put.busy} />
            ) : (
              <>
                <VideoLink editing={editing} />
                <FileDrop accept={ACCEPT.video} hint="O súbelo de hasta 600 MB. Si se corta la señal, sigue donde iba." onFiles={pick} busy={put.busy}>
                  Subir video
                </FileDrop>
              </>
            )}
            <Problem of={put.problem} />
          </Stack>
        )}
      </Card>
    </Section>
  );
}

function VideoLink({ editing: { lesson, change }, onDone }: Props & { /** Cambió, o ya no lo quiere cambiar. */ onDone?: () => void }) {
  const [link, setLink] = useState(lesson.videoUrl ?? "");
  const save = useAction((videoUrl: string) => change({ videoUrl }), { inline: true, ...(onDone ? { onDone } : {}) });
  const text = link.trim();
  const submit = () => {
    if (text && text !== lesson.videoUrl) {
      void save.run(text);
    }
  };
  return (
    <Stack gap={3}>
      <TextField
        type="url"
        icon={Link2}
        label="Enlace de YouTube o Vimeo"
        placeholder="Pégalo aquí"
        maxLength={2000}
        value={link}
        onChange={(next) => {
          setLink(next);
          save.clear();
        }}
        onEnter={submit}
        onBlur={() => save.problem || submit()}
        error={save.fields.videoUrl}
      />
      <Problem of={save.fields.videoUrl ? null : save.problem} />
      <Buttons>
        {text ? (
          <Button busy={save.busy} disabled={text === lesson.videoUrl} onClick={submit}>
            Poner video
          </Button>
        ) : null}
        {onDone ? (
          <Button variant="quiet" onClick={onDone}>
            Cancelar
          </Button>
        ) : null}
      </Buttons>
    </Stack>
  );
}

function Current({ editing, video, onFiles, busy }: Props & { video: NonNullable<Lesson["video"]>; onFiles: (files: File[]) => void; busy: boolean }) {
  const { lesson, change, reload } = editing;
  const { videoFile, videoUrl } = lesson;
  const [linking, setLinking] = useState(false);
  const remove = useAction(async () => {
    const sure = await confirmAction({
      title: "¿Quitar el video?",
      body: videoFile ? "La clase se queda sin él. Para ponerlo otra vez hay que volver a subirlo." : "La clase se queda sin él. Lo puedes volver a poner con su enlace.",
      confirm: "Quitar video",
      danger: true
    });
    if (sure) {
      await change({ videoUrl: null, videoAssetId: null });
    }
  });
  return (
    <>
      <VideoPlayer source={video} title={lesson.title} rememberAs={`armar-${lesson.id}`} onExpired={reload} />
      <Soft small>
        {videoFile ? [videoFile.title, sizeText(videoFile.sizeBytes)].filter(Boolean).join(" · ") : "Comprueba que aquí se vea. Si el video es privado, tu gente tampoco lo va a ver."}
      </Soft>
      {linking ? (
        <VideoLink editing={editing} onDone={() => setLinking(false)} />
      ) : (
        <Buttons>
          <Button size="sm" icon={Link2} onClick={() => setLinking(true)}>
            {videoUrl ? "Cambiar enlace" : "Usar un enlace"}
          </Button>
          <FileButton size="sm" icon={Upload} accept={ACCEPT.video} onFiles={onFiles} busy={busy}>
            {videoFile ? "Subir otro" : "Subir uno"}
          </FileButton>
          <Button size="sm" variant="quiet" icon={Trash2} busy={remove.busy} onClick={() => void remove.run()}>
            Quitar
          </Button>
        </Buttons>
      )}
    </>
  );
}
