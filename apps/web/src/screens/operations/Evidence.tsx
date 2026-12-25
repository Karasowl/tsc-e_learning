"use client";

/** La foto de la lista firmada o de la capacitación, tomada ahí mismo. */
import { useState } from "react";
import { Camera, CloudOff, Upload } from "lucide-react";
import { fileUrl } from "@/lib/api";
import type { SessionDetail } from "@/lib/contract";
import { dropPhoto, retryPhoto, sendPhoto, sendPhotos, useHeldPhoto, usePhotoProgress } from "@/lib/evidence";
import { percentText } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useLeaveGuard } from "@/lib/router";
import { Files } from "@/parts/files";
import { ACCEPT, Button, Buttons, Callout, Card, confirmAction, FileButton, shrinkImage, Soft, Stack, Strong } from "@/ui";
import styles from "./operations.module.css";

export function Evidence({ session }: { session: SessionDetail }) {
  const { id, evidence, canManage, status } = session;
  const touch = useMedia("(pointer: coarse)");
  const photo = useHeldPhoto(id);
  const percent = usePhotoProgress(id);
  const busy = percent !== null;
  // Guardada en el teléfono se puede salir: se manda sola.
  useLeaveGuard(photo !== null && !photo.kept, () =>
    confirmAction({
      title: "¿Salir sin mandar la foto?",
      body: "Todavía no llega y no cupo en este teléfono. Si cierras la app, la vas a tener que tomar otra vez.",
      confirm: "Salir",
      cancel: "Seguir aquí",
      danger: true
    })
  );

  const pick = async ([file]: File[]) => {
    if (file) {
      await sendPhoto(session, file.type.startsWith("image/") ? await shrinkImage(file) : file, evidence?.id ?? null);
    }
  };
  const canChange = canManage && status !== "CANCELLED";
  if (!evidence && !canChange && !photo) {
    return null;
  }
  return (
    <Card>
      <Stack gap={3}>
        <Stack gap={1}>
          <Strong>Evidencia</Strong>
          {evidence ? null : <Soft small>Una foto de la lista firmada o de la capacitación.</Soft>}
        </Stack>
        {evidence ? <Shown key={evidence.id} file={evidence} /> : null}
        {photo?.problem ? (
          <div role="alert">
            <Callout
              tone="bad"
              action={
                <Buttons>
                  <Button size="sm" onClick={() => retryPhoto(id, evidence?.id ?? null)}>
                    Mandarla
                  </Button>
                  <Button size="sm" variant="quiet" onClick={() => void dropPhoto(id)}>
                    Descartarla
                  </Button>
                </Buttons>
              }
            >
              {photo.problem}
            </Callout>
          </div>
        ) : photo?.waiting && !busy ? (
          <Callout
            tone="warn"
            icon={CloudOff}
            action={
              <Button size="sm" onClick={() => void sendPhotos()}>
                Mandar ahora
              </Button>
            }
          >
            {photo.kept
              ? "La foto quedó guardada en este teléfono. Se manda sola al volver la señal, aunque cierres esta pantalla."
              : "La foto se manda sola al volver la señal. No cupo en este teléfono, así que no cierres la app."}
          </Callout>
        ) : null}
        {canChange ? (
          <Buttons>
            {touch ? (
              <FileButton camera size="sm" accept={ACCEPT.image} icon={Camera} busy={busy} onFiles={(files) => void pick(files)}>
                {busy ? `Mandando ${percentText(percent)}` : evidence || photo ? "Tomar otra foto" : "Tomar foto"}
              </FileButton>
            ) : null}
            {touch && busy ? null : (
              <FileButton size="sm" accept={`${ACCEPT.image},application/pdf`} icon={Upload} busy={busy} onFiles={(files) => void pick(files)}>
                {busy ? `Mandando ${percentText(percent)}` : touch ? "Subir archivo" : evidence || photo ? "Cambiar archivo" : "Subir foto o PDF"}
              </FileButton>
            )}
          </Buttons>
        ) : null}
      </Stack>
    </Card>
  );
}

/** La foto se ve de una vez. Un PDF, o una foto que no cargó, sale como archivo para abrirlo. */
function Shown({ file }: { file: NonNullable<SessionDetail["evidence"]> }) {
  const [failed, setFailed] = useState(false);
  return file.mimeType?.startsWith("image/") && !failed ? (
    <a href={fileUrl(file.url)} target="_blank" rel="noopener noreferrer" className={styles.photo} aria-label="Ver la foto completa">
      <img src={fileUrl(file.url)} alt="Evidencia de la capacitación" loading="lazy" onError={() => setFailed(true)} />
    </a>
  ) : (
    <Files files={[file]} />
  );
}
