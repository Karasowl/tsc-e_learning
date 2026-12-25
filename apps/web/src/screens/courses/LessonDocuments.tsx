"use client";

/** Los documentos que acompañan a la clase. Se suben uno tras otro. */
import { SquarePen, X } from "lucide-react";
import { api, ApiProblem } from "@/lib/api";
import type { FileLink } from "@/lib/contract";
import { asProblem, useAction } from "@/lib/data";
import { Files } from "@/parts/files";
import { ACCEPT, askText, Card, confirmAction, FileDrop, IconButton, Problem, Section, Stack } from "@/ui";
import { TITLE_MAX } from "./course-words";
import type { LessonEditing } from "./lesson-editing";
import type { Track } from "./uploads";
import { UploadProgress } from "./UploadProgress";
import { useBigUpload } from "./useBigUpload";

export function LessonDocuments({ editing: { lesson, reload }, track }: { editing: LessonEditing; track: Track }) {
  const { upload, send, cancel } = useBigUpload(track);
  const add = useAction(
    async (files: File[]) => {
      // Que uno no sirva no detiene a los demás: al final se dice cuál y por qué.
      const failed: string[] = [];
      for (const [index, file] of files.entries()) {
        try {
          await send(file, { lessonId: lesson.id }, files.length > 1 ? `${index + 1} de ${files.length}. ${file.name}` : file.name);
        } catch (error) {
          failed.push(`${file.name}: ${asProblem(error).message}`);
        }
      }
      await reload();
      if (failed.length > 0) {
        throw new ApiProblem(`${failed.length === 1 ? "No se subió" : "No se subieron"} ${failed.join(" ")}`, 400);
      }
    },
    { inline: true }
  );
  const rename = useAction(async (file: FileLink) => {
    const title = await askText({ title: "Cambiar el nombre del documento", label: "Nombre", initial: file.title, maxLength: TITLE_MAX, confirm: "Cambiar nombre" });
    if (title && title !== file.title) {
      await api.put(`/assets/${file.id}`, { title });
      await reload();
    }
  });
  const remove = useAction(async (file: FileLink) => {
    const sure = await confirmAction({
      title: `¿Quitar ${file.title}?`,
      body: "Se borra de la clase y ya nadie lo puede abrir.",
      confirm: "Quitar documento",
      danger: true
    });
    if (sure) {
      await api.delete(`/assets/${file.id}`);
      await reload();
    }
  });
  return (
    <Section title="Documentos">
      <Card>
        <Stack gap={4}>
          {lesson.documents.length > 0 ? (
            <Files
              files={lesson.documents}
              end={(file) => (
                <>
                  <IconButton icon={SquarePen} label={`Cambiar el nombre de ${file.title}`} disabled={rename.busy} onClick={() => void rename.run(file)} />
                  <IconButton icon={X} label={`Quitar ${file.title}`} disabled={remove.busy} onClick={() => void remove.run(file)} />
                </>
              )}
            />
          ) : null}
          {upload ? (
            <UploadProgress of={upload} onCancel={cancel} />
          ) : (
            <FileDrop
              accept={ACCEPT.document}
              multiple
              hint="PDF, Word, Excel, imágenes o audio. Hasta 100 MB cada uno."
              onFiles={(files) => void add.run(files)}
              busy={add.busy}
            >
              Subir documentos
            </FileDrop>
          )}
          <Problem of={add.problem} />
        </Stack>
      </Card>
    </Section>
  );
}
