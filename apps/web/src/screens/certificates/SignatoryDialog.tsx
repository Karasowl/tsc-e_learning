"use client";

/** Quién firma: sus datos y, después, su firma dibujada o en imagen. La firma se puede dejar para ponerla a mano. */
import { useState } from "react";
import { ImageUp } from "lucide-react";
import { api, fileUrl, upload } from "@/lib/api";
import type { Signatory, SignatoryInput } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { useForm } from "@/lib/form";
import { firstName } from "@/lib/format";
import { Button, Callout, Dialog, FileButton, Problem, SignaturePad, Stack, TextField } from "@/ui";
import styles from "./design.module.css";

export function SignatoryDialog({
  signatory,
  step: first,
  full,
  onClose,
  onSaved
}: {
  /** A quién se corrige. Null: uno nuevo. */
  signatory: Signatory | null;
  step: "data" | "signature";
  /** Ya firman todos los que caben: uno nuevo se guarda sin firmar todavía. */
  full: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [current, setCurrent] = useState(signatory);
  const [step, setStep] = useState(first);
  return step === "signature" && current ? (
    <SignatureStep of={current} isNew={signatory === null} onClose={onClose} onSaved={onSaved} />
  ) : (
    <DataStep
      of={signatory}
      waits={full && !signatory}
      onClose={onClose}
      onSaved={(saved) => {
        onSaved();
        if (signatory) {
          onClose();
        } else {
          setCurrent(saved);
          setStep("signature");
        }
      }}
    />
  );
}

function DataStep({ of: signatory, waits, onClose, onSaved }: { of: Signatory | null; waits: boolean; onClose: () => void; onSaved: (saved: Signatory) => void }) {
  const form = useForm<SignatoryInput>({ name: signatory?.name ?? "", jobTitle: signatory?.jobTitle ?? "" });
  const { name, jobTitle } = form.values;
  const save = useAction(
    () => (signatory ? api.put<Signatory>(`/signatories/${signatory.id}`, { name, jobTitle }) : api.post<Signatory>("/signatories", { name, jobTitle, active: !waits })),
    { ...(signatory ? { ok: "Datos guardados." } : {}), inline: true, onDone: onSaved }
  );
  return (
    <Dialog
      open
      size="small"
      title={signatory ? "Corregir firmante" : "Agregar firmante"}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => void save.run()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            {signatory ? "Guardar cambios" : "Seguir con la firma"}
          </Button>
        </>
      }
    >
      <Stack gap={4}>
        {waits ? (
          <Callout title="Ya firman tres, que son los que caben">Se guarda sin firmar por ahora. Cuando otro deje de firmar, lo pones en su lugar.</Callout>
        ) : null}
        <TextField label="Nombre completo" hint="Como va debajo de su firma." autoCapitalize="words" maxLength={80} autoFocus {...form.field("name")} error={save.fields.name} />
        <TextField label="Cargo" placeholder="Dirección general" maxLength={80} {...form.field("jobTitle")} error={save.fields.jobTitle} />
        {save.fields.name || save.fields.jobTitle ? null : <Problem of={save.problem} />}
      </Stack>
    </Dialog>
  );
}

function SignatureStep({ of: signatory, isNew, onClose, onSaved }: { of: Signatory; isNew: boolean; onClose: () => void; onSaved: () => void }) {
  const name = firstName(signatory.name);
  // Al firmar desde la orilla, el teléfono lo puede tomar como "atrás": se pregunta antes de perder el trazo.
  const [drawn, setDrawn] = useState(false);
  const send = useAction((image: Blob) => upload<Signatory>(`/signatories/${signatory.id}/signature`, image instanceof File ? image : new File([image], "firma.png", { type: "image/png" })), {
    ok: `Ya quedó la firma de ${name}.`,
    inline: true,
    onDone: () => {
      onSaved();
      onClose();
    }
  });
  return (
    <Dialog
      open
      title={`Firma de ${signatory.name}`}
      lead="Que firme aquí con el dedo o con el ratón."
      dirty={drawn}
      onClose={onClose}
      footer={<Button onClick={onClose}>{isNew ? "Dejarla para firmar a mano" : "Cancelar"}</Button>}
    >
      <Stack gap={5}>
        {signatory.signatureUrl ? (
          <Stack gap={2}>
            <span>La que tiene ahora:</span>
            <span className={styles.signature}>
              <img src={fileUrl(signatory.signatureUrl)} alt={`Firma de ${signatory.name}`} />
            </span>
          </Stack>
        ) : null}
        <SignaturePad busy={send.busy} onDraw={setDrawn} onSave={(image) => void send.run(image)} />
        <Problem of={send.problem} />
        <Stack gap={2}>
          <p>¿Ya la tienes en imagen? Súbela en PNG con fondo transparente.</p>
          <div>
            <FileButton accept="image/png" icon={ImageUp} disabled={send.busy} onFiles={([file]) => file && void send.run(file)}>
              Subir imagen
            </FileButton>
          </div>
        </Stack>
      </Stack>
    </Dialog>
  );
}
