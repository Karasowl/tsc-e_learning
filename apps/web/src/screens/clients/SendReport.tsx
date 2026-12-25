"use client";

import { useState } from "react";
import { CheckCheck, Copy, Download, FileSpreadsheet, MessageCircle, Pencil } from "lucide-react";
import { canShareFiles } from "@/lib/api";
import type { ClientReportDetail } from "@/lib/contract";
import { copyText } from "@/lib/copy";
import { dateLong } from "@/lib/format";
import { DownloadButton, ShareButton } from "@/parts/files";
import { Button, Buttons, Card, Section, Soft, Stack } from "@/ui";
import { SentDialog } from "./SentDialog";
import { viaWords } from "./words";
import styles from "./clients.module.css";

/**
 * Todo para que el reporte le llegue al cliente: el archivo, el mensaje que lo acompaña y dejar
 * anotado que ya se mandó. Después de mandarlo desde aquí se pregunta si ya quedó.
 */
export function SendReport({ report, onSaved }: { report: ClientReportDetail; onSaved: (report: ClientReportDetail) => void }) {
  const [marking, setMarking] = useState<{ via?: string } | null>(null);
  const [shares] = useState(canShareFiles);
  const { id, title, message, sentAt, sentVia } = report;
  const file = `/client-reports/${id}/file`;
  const ask = (via?: string) => {
    if (!sentAt) {
      setMarking(via ? { via } : {});
    }
  };
  return (
    <Section title="Mandarlo al cliente">
      <Card>
        <div className={styles.steps}>
          <Stack gap={3}>
            <h3>El archivo</h3>
            <ShareButton path={`${file}.pdf`} name={`${title}.pdf`} variant="primary" wide text={message} onDone={() => ask()}>
              Compartir PDF
            </ShareButton>
            <DownloadButton path={`${file}.pdf`} name={`${title}.pdf`} variant={shares ? "secondary" : "primary"} wide icon={Download}>
              Descargar PDF
            </DownloadButton>
            <DownloadButton path={`${file}.xlsx`} name={`${title}.xlsx`} wide icon={FileSpreadsheet}>
              Descargar Excel
            </DownloadButton>
          </Stack>
          <Stack gap={3}>
            <h3>El mensaje</h3>
            <p className={styles.message}>{message}</p>
            <Buttons>
              <Button icon={Copy} onClick={() => void copyText(message, "Mensaje copiado")}>
                Copiar mensaje
              </Button>
              <Button
                variant="whatsapp"
                icon={MessageCircle}
                target="_blank"
                href={report.whatsappUrl ?? `https://wa.me/?text=${encodeURIComponent(message)}`}
                onClick={() => ask("WhatsApp")}
              >
                Abrir WhatsApp
              </Button>
            </Buttons>
            <Soft small>
              {report.whatsappUrl
                ? "Abre su chat con el mensaje ya escrito. Falta agregarle el PDF."
                : "Este cliente no tiene un celular guardado, así que vas a escoger el chat. Falta agregarle el PDF."}
            </Soft>
          </Stack>
          <Stack gap={3}>
            <h3>{sentAt ? "Ya se mandó" : "Cuando lo mandes"}</h3>
            {sentAt ? (
              <>
                <p>{`El ${dateLong(sentAt)}${sentVia ? `, ${viaWords(sentVia)}` : ""}.`}</p>
                <Button size="sm" icon={Pencil} onClick={() => setMarking({})}>
                  Corregir
                </Button>
              </>
            ) : (
              <>
                <Soft>Anótalo para que todos sepan que el cliente ya lo tiene.</Soft>
                <Button icon={CheckCheck} wide onClick={() => setMarking({})}>
                  Marcar como mandado
                </Button>
              </>
            )}
          </Stack>
        </div>
      </Card>
      {marking ? <SentDialog report={report} via={marking.via} onClose={() => setMarking(null)} onSaved={onSaved} /> : null}
    </Section>
  );
}
