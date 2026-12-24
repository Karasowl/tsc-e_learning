"use client";

/** La foto de la lista firmada o de la capacitación, tomada ahí mismo. */
import { useEffect, useRef, useState } from "react";
import { Camera, CloudOff, Upload } from "lucide-react";
import { fileUrl, upload } from "@/lib/api";
import { whenBackOnline } from "@/lib/connection";
import type { SessionDetail } from "@/lib/contract";
import { fill, useAction } from "@/lib/data";
import { percentText } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { sessionPath } from "@/lib/roll-call";
import { useLeaveGuard } from "@/lib/router";
import { Files } from "@/parts/files";
import { ACCEPT, Button, Buttons, Callout, Card, confirmAction, FileButton, Problem, shrinkImage, Soft, Stack, Strong } from "@/ui";
import styles from "./operations.module.css";

export function Evidence({ session }: { session: SessionDetail }) {
  const { id, evidence, canManage, status } = session;
  const touch = useMedia("(pointer: coarse)");
  /** La que todavía no llega. Con mala señal se queda aquí y se vuelve a mandar sola. */
  const [waiting, setWaiting] = useState<File | null>(null);
  const [percent, setPercent] = useState(0);
  const send = useAction(
    async (file: File) => {
      setPercent(0);
      return upload<SessionDetail>(`${sessionPath(id)}/evidence`, file, { onProgress: setPercent });
    },
    {
      inline: true,
      ok: "Evidencia guardada",
      onDone: (saved) => {
        setWaiting(null);
        fill(sessionPath(id), saved);
      }
    }
  );
  const held = waiting !== null && send.problem?.offline === true;
  const latest = useRef({ waiting, run: send.run });
  latest.current = { waiting, run: send.run };
  useEffect(
    () =>
      whenBackOnline(() => {
        const { waiting: file, run } = latest.current;
        if (file) {
          void run(file);
        }
      }),
    []
  );
  useLeaveGuard(waiting !== null && (held || send.busy), () =>
    confirmAction({
      title: "¿Salir sin mandar la foto?",
      body: "Todavía no llega. Si sales de esta pantalla, la vas a tener que tomar otra vez.",
      confirm: "Salir",
      cancel: "Seguir aquí",
      danger: true
    })
  );

  const pick = async ([file]: File[]) => {
    if (file) {
      const ready = file.type.startsWith("image/") ? await shrinkImage(file) : file;
      setWaiting(ready);
      void send.run(ready);
    }
  };
  const canChange = canManage && status !== "CANCELLED";
  if (!evidence && !canChange) {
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
        {held ? (
          <Callout
            tone="warn"
            icon={CloudOff}
            action={
              <Button size="sm" onClick={() => void send.run(waiting)}>
                Mandar ahora
              </Button>
            }
          >
            La foto está en este teléfono y se manda sola al volver la señal. No cierres esta pantalla.
          </Callout>
        ) : (
          <Problem of={send.problem} />
        )}
        {canChange ? (
          <Buttons>
            {touch ? (
              <FileButton camera size="sm" accept={ACCEPT.image} icon={Camera} busy={send.busy} onFiles={(files) => void pick(files)}>
                {send.busy ? `Mandando ${percentText(percent)}` : evidence ? "Tomar otra foto" : "Tomar foto"}
              </FileButton>
            ) : null}
            {touch && send.busy ? null : (
              <FileButton size="sm" accept={`${ACCEPT.image},application/pdf`} icon={Upload} busy={send.busy} onFiles={(files) => void pick(files)}>
                {send.busy ? `Mandando ${percentText(percent)}` : touch ? "Subir archivo" : evidence ? "Cambiar archivo" : "Subir foto o PDF"}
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
