"use client";

/** El PDF ya está listo: cómo imprimirlo, y marcarlas cuando de verdad hayan salido. */
import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { Download } from "@/lib/api";
import type { CertificateRow } from "@/lib/contract";
import { plural } from "@/lib/format";
import { Button, Dialog, Stack } from "@/ui";
import styles from "./certificates.module.css";
import { useTrack } from "./useTrack";

export function PrintedDialog({
  rows,
  file,
  onClose,
  onMarked
}: {
  rows: CertificateRow[];
  file: Download;
  onClose: () => void;
  onMarked: () => void;
}) {
  const track = useTrack();
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const made = URL.createObjectURL(file.blob);
    setUrl(made);
    // Si ya se abrió en otra pestaña, el iPhone todavía lo está leyendo.
    return () => void setTimeout(() => URL.revokeObjectURL(made), 60_000);
  }, [file]);
  const waiting = rows.filter((row) => !row.printedAt);
  return (
    <Dialog
      open
      size="small"
      title={rows.length === 1 ? "La constancia ya está lista para imprimir" : `${plural(rows.length, "constancia lista", "constancias listas")} para imprimir`}
      onClose={onClose}
      footer={
        waiting.length > 0 ? (
          <>
            <Button onClick={onClose}>Todavía no</Button>
            <Button variant="primary" busy={track.busy} onClick={() => void track.mark(waiting, "PRINTED").then((ok) => ok && onMarked())}>
              {waiting.length === 1 ? "Marcar como impresa" : "Marcar como impresas"}
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={onClose}>
            Listo
          </Button>
        )
      }
    >
      <Stack gap={4}>
        <p>
          {rows.length === 1 ? "Se guardó en tus descargas." : "Se guardaron en tus descargas, en un solo PDF y una por hoja."} Para que salgan bien:
        </p>
        <ul className={styles.tips}>
          <li>Opalina tamaño carta, con la hoja acostada.</li>
          <li>Tamaño real o 100%, sin ajustar a la hoja.</li>
        </ul>
        {url ? (
          <div>
            <Button icon={ExternalLink} href={url} target="_blank">
              Abrir el PDF
            </Button>
          </div>
        ) : null}
        {waiting.length > 0 ? (
          <p>
            {rows.length === 1 ? "¿Ya salió bien de la impresora?" : "¿Ya salieron bien de la impresora?"}
            {waiting.length < rows.length ? ` ${waiting.length === 1 ? "Solo falta marcar 1" : `Faltan de marcar ${waiting.length}`}, las demás ya lo estaban.` : ""}
          </p>
        ) : null}
      </Stack>
    </Dialog>
  );
}
