"use client";

/** Agregar una constancia de otro lugar, con foto o PDF. */
import { useEffect, useState } from "react";
import { Camera, Paperclip, X } from "lucide-react";
import { upload } from "@/lib/api";
import type { ExternalCertificate, IsoDate, PersonRef } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { useForm } from "@/lib/form";
import { sizeText } from "@/lib/format";
import { ACCEPT, Button, DateField, Dialog, FileButton, Grid, IconButton, Meter, Problem, Row, shrinkImage, Stack, TextField } from "@/ui";
import styles from "./person.module.css";

export function ExternalCertificateForm({ person, onClose }: { person: Pick<PersonRef, "id" | "name">; onClose: () => void }) {
  const form = useForm({ title: "", issuer: "", issuedAt: null as IsoDate | null, validUntil: null as IsoDate | null });
  const [file, setFile] = useState<File | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [missing, setMissing] = useState(false);
  const save = useAction(
    async () => {
      const ready = file?.type.startsWith("image/") ? await shrinkImage(file, 2000) : file;
      return upload<ExternalCertificate>(`/people/${person.id}/external-certificates`, ready, { fields: form.values, onProgress: setPercent });
    },
    {
      inline: true,
      ok: "Constancia guardada en su expediente.",
      onDone: () => {
        refresh("/people");
        onClose();
      }
    }
  );
  const { title, issuer } = form.values;
  const submit = () => {
    const lacking = !title.trim() || !issuer.trim();
    setMissing(lacking);
    if (!lacking) {
      setPercent(null);
      void save.run();
    }
  };
  return (
    <Dialog
      open
      title="Constancia de otro lugar"
      lead={`Para el expediente de ${person.name}.`}
      dirty={form.dirty || file !== null}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            Guardar constancia
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        {file ? (
          <Picked file={file} onRemove={() => setFile(null)} />
        ) : (
          <Row gap={2}>
            <FileButton camera accept={ACCEPT.image} icon={Camera} onFiles={([picture]) => setFile(picture ?? null)}>
              Tomar foto
            </FileButton>
            <FileButton accept={`${ACCEPT.image},application/pdf`} icon={Paperclip} onFiles={([picked]) => setFile(picked ?? null)}>
              Escoger archivo
            </FileButton>
          </Row>
        )}
        <TextField
          label="¿De qué es?"
          placeholder="Primeros auxilios"
          maxLength={160}
          error={save.fields.title ?? (missing && !title.trim() ? "Escribe de qué es la constancia." : undefined)}
          {...form.field("title")}
        />
        <TextField
          label="¿Quién la dio?"
          placeholder="Cruz Roja"
          maxLength={160}
          error={save.fields.issuer ?? (missing && !issuer.trim() ? "Escribe quién la dio." : undefined)}
          {...form.field("issuer")}
        />
        <Grid min={200} gap={5}>
          <DateField label="Fecha en que se la dieron" optional error={save.fields.issuedAt} {...form.field("issuedAt")} />
          <DateField label="Vale hasta el" optional edge="end" error={save.fields.validUntil} {...form.field("validUntil")} />
        </Grid>
        {save.busy && file && percent !== null ? <Meter label="Subiendo" value={percent} /> : null}
        {Object.keys(save.fields).length > 0 ? null : <Problem of={save.problem} />}
      </Stack>
    </Dialog>
  );
}

function Picked({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file.type.startsWith("image/")) {
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <div className={styles.picked}>
      {/* No todos los aparatos saben pintar todos los formatos de foto. */}
      {url ? <img src={url} alt="Vista previa de la foto" onError={() => setUrl(null)} /> : <Paperclip aria-hidden />}
      <span>
        <strong>{file.name}</strong>
        <small>{sizeText(file.size)}</small>
      </span>
      <IconButton icon={X} label="Quitar el archivo" onClick={onRemove} />
    </div>
  );
}
