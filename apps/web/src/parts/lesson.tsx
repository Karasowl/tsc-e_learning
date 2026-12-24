"use client";

/** Lo de adentro de una clase: video, texto y documentos. Igual para quien la toma y para quien la arma. */
import { FileText } from "lucide-react";
import type { LessonDetail } from "@/lib/contract";
import { Empty, Listen, plainText, RichText, Section, Stack, VideoPlayer } from "@/ui";
import { Files } from "./files";

export function LessonBody({
  lesson,
  onExpired
}: {
  lesson: Pick<LessonDetail, "id" | "title" | "body" | "video" | "documents">;
  /** Pide la clase otra vez: la dirección de un video propio caduca. */
  onExpired?: () => Promise<unknown>;
}) {
  const { body, video, documents } = lesson;
  const words = plainText(body);
  if (!video && !words && !body?.includes("<img") && documents.length === 0) {
    return (
      <Empty icon={FileText} title="Esta clase todavía no tiene contenido">
        Aquí van a salir su video, su texto y sus documentos.
      </Empty>
    );
  }
  return (
    <Stack gap={6}>
      {video ? <VideoPlayer source={video} title={lesson.title} rememberAs={lesson.id} {...(onExpired ? { onExpired } : {})} /> : null}
      {body ? (
        <Stack gap={4}>
          <Listen text={words} label="Escuchar la clase" />
          <RichText html={body} />
        </Stack>
      ) : null}
      {documents.length > 0 ? (
        <Section title="Documentos" level={3}>
          <Files files={documents} tone="red" />
        </Section>
      ) : null}
    </Stack>
  );
}
