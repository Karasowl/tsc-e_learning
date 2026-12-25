"use client";

/** Revocar una constancia: el motivo, qué le pasa a la persona y qué hacer con el papel que ya anda fuera. */
import { useState } from "react";
import { api } from "@/lib/api";
import type { CertificateRow } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { firstName } from "@/lib/format";
import { Button, Callout, Dialog, Problem, Stack, TextArea, toast } from "@/ui";
import styles from "./certificates.module.css";
import { refreshCertificates } from "./words";

export function RevokeDialog({ of: row, onClose }: { of: CertificateRow; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const name = firstName(row.person.name);
  const revoke = useAction(() => api.post<CertificateRow>(`/certificates/${row.id}/revoke`, { reason: reason.trim() }), {
    inline: true,
    onDone: () => {
      refreshCertificates();
      toast.ok(`Quedó revocada. A ${name} ya le llegó el aviso con el motivo.`);
      onClose();
    }
  });
  const outside = [
    row.deliveredAt ? `Pídele a ${name} que regrese el papel que se le entregó.` : "",
    row.clientSharedAt ? "Avísale al cliente que la que tiene ya no vale." : ""
  ].filter(Boolean);
  return (
    <Dialog
      open
      size="small"
      title={`¿Revocar la constancia de ${row.person.name}?`}
      lead={
        <>
          {row.course.title}, folio <span className={styles.folio}>{row.folio}</span>
        </>
      }
      dirty={reason.trim() !== ""}
      onClose={onClose}
      onSubmit={() => void revoke.run()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={revoke.busy}>
            Revocar constancia
          </Button>
        </>
      }
    >
      <Stack gap={4}>
        <p>
          Deja de valer desde hoy, y eso va a leer quien la consulte con su código. {name} sigue con el curso acreditado, así que después puedes emitirle otra con un folio
          nuevo.
        </p>
        {outside.length > 0 ? (
          <Callout tone="warn" title="Ya anda fuera">
            {outside.join(" ")}
          </Callout>
        ) : null}
        <TextArea
          label="Motivo"
          hint={`Lo va a leer ${name}.`}
          rows={3}
          maxLength={300}
          value={reason}
          onChange={(text) => {
            setReason(text);
            revoke.clear();
          }}
          error={revoke.fields.reason}
          autoFocus
        />
        {revoke.fields.reason ? null : <Problem of={revoke.problem} />}
      </Stack>
    </Dialog>
  );
}
