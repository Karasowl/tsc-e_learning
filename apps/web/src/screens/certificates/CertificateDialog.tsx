"use client";

/** Una constancia: en qué va su papel, sus datos y lo que se puede hacer con ella. */
import { useState } from "react";
import { Ban, FilePlus2, Link2, Printer, UserRound } from "lucide-react";
import type { CertificateRow, CertificatesPage } from "@/lib/contract";
import { copyText } from "@/lib/copy";
import { useApi } from "@/lib/data";
import { dateLong, firstName, listText, percentText, plural } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { DownloadButton, ShareButton } from "@/parts/files";
import { Button, Buttons, Callout, Dialog, Facts, Menu, Row, Stack } from "@/ui";
import styles from "./certificates.module.css";
import { CertificatePath } from "./CertificatePath";
import { CertificateState, validity } from "./CertificateState";
import { RevokeDialog } from "./RevokeDialog";
import { useIssue } from "./useIssue";
import { usePrint } from "./usePrint";

export function CertificateDialog({ of: opened, onOpen, onClose }: { of: CertificateRow; onOpen: (row: CertificateRow) => void; onClose: () => void }) {
  const me = useMe();
  const [revoking, setRevoking] = useState(false);
  // Al marcarla puede salirse de los filtros de la lista: aquí se pide por su folio.
  const { data } = useApi<CertificatesPage>("/certificates", { search: opened.folio, pageSize: 1 });
  const row = data?.items.find((item) => item.id === opened.id) ?? opened;
  const issues = can(me, "CERTIFICATES_ISSUE");
  const valid = row.status === "ISSUED";
  const print = usePrint();
  const { person } = row;
  return (
    <Dialog
      open
      title={person.name}
      lead={row.course.title}
      onClose={onClose}
      footer={
        <>
          <span className={styles.more}>
            <Menu
              boxed
              label="Más acciones"
              items={[
                { label: `Ver a ${firstName(person.name)}`, hint: "Su expediente con todas sus constancias", icon: UserRound, href: `/gestion/personas/${person.id}?vista=constancias` },
                { label: "Copiar enlace para comprobarla", hint: "Quien lo abra ve si es válida", icon: Link2, onSelect: () => void copyText(row.verifyUrl, "Enlace copiado.") },
                ...(issues && valid ? ["line" as const, { label: "Revocar", icon: Ban, danger: true, onSelect: () => setRevoking(true) }] : [])
              ]}
            />
          </span>
          {issues && valid ? (
            <Button variant={row.printedAt ? "secondary" : "primary"} icon={Printer} busy={print.busy} onClick={() => void print.run([row])}>
              {row.printedAt ? "Imprimir otra vez" : "Imprimir"}
            </Button>
          ) : (
            <Button onClick={onClose}>Cerrar</Button>
          )}
        </>
      }
    >
      <Stack gap={5}>
        <Row gap={3}>
          <span className={styles.folio}>{row.folio}</span>
          {/* Al marcar un paso, quien no ve la pantalla oye en qué quedó. */}
          <span role="status">
            <CertificateState of={row} />
          </span>
        </Row>
        {valid ? <PaperName of={row} /> : <Revoked of={row} canIssue={issues} onIssued={onOpen} />}
        <CertificatePath of={row} editable={issues && valid} />
        <Facts
          items={[
            valid && ["Vigencia", validity(row).text],
            ["Servicio", row.service?.name],
            ["Número de empleado", person.employeeCode ? <span className="mono">{person.employeeCode}</span> : null],
            ["Calificación", row.scorePercent === null ? null : percentText(row.scorePercent)],
            ["Duración", row.hours ? plural(row.hours, "hora", "horas") : null],
            ["La firman", listText(row.signatories.map((item) => item.name), 4)]
          ]}
        />
        {valid ? (
          <Stack gap={2}>
            <Buttons>
              <DownloadButton path={`/certificates/${row.id}/pdf`} query={{ variant: "digital", download: 1 }}>
                Bajar PDF firmado
              </DownloadButton>
              <ShareButton path={`/certificates/${row.id}/pdf`} query={{ variant: "digital", download: 1 }}>
                Mandar
              </ShareButton>
            </Buttons>
            <small className={styles.note}>Trae las firmas puestas, para mandarlo por WhatsApp o correo. El que se imprime va sin ellas, para firmarse a mano.</small>
          </Stack>
        ) : null}
      </Stack>
      {print.dialog}
      {revoking ? <RevokeDialog of={row} onClose={() => setRevoking(false)} /> : null}
    </Dialog>
  );
}

/** El papel lleva el nombre como estaba escrito ese día. Si después se corrigió, hay que emitir otra. */
function PaperName({ of: { personName, person } }: { of: CertificateRow }) {
  return personName === person.name ? null : (
    <Callout tone="warn" title={`En el papel dice "${personName}"`}>
      Su nombre cambió después de emitirla. Si el del papel tiene un error, revócala y emite otra.
    </Callout>
  );
}

function Revoked({ of: row, canIssue, onIssued }: { of: CertificateRow; canIssue: boolean; onIssued: (row: CertificateRow) => void }) {
  const issue = useIssue({ onDone: onIssued });
  return (
    <Callout
      tone="bad"
      icon={Ban}
      title={row.revokedAt ? `Se revocó el ${dateLong(row.revokedAt)}` : "Está revocada"}
      action={
        canIssue && row.current ? (
          <Button
            size="sm"
            icon={FilePlus2}
            busy={issue.current !== null}
            onClick={() => void issue.run({ person: row.person, course: row.course, revoked: { folio: row.folio, reason: row.revokeReason } })}
          >
            Emitir otra
          </Button>
        ) : null
      }
    >
      {row.revokeReason ? `Motivo: ${row.revokeReason.replace(/\.?$/, ".")}` : "Ya no vale."}
      {row.current ? "" : " Después se le emitió otra."}
    </Callout>
  );
}
