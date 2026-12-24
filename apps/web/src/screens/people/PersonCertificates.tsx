"use client";

/** Expediente, constancias: las de TSC y las que trae de otros lugares. */
import { useState } from "react";
import { Award, FileBadge, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { ExternalCertificate, Ok, PersonFile } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { dateShort, daysUntil, firstName } from "@/lib/format";
import { CertificateItem } from "@/parts/rows";
import { Files } from "@/parts/files";
import { Button, Card, confirmAction, Empty, IconButton, IconTile, List, ListItem, Pill, Section, Stack } from "@/ui";
import { ExternalCertificateForm } from "./ExternalCertificateForm";
import styles from "./person.module.css";

export function PersonCertificates({ file: { person, certificates, externalCertificates } }: { file: PersonFile }) {
  const [adding, setAdding] = useState(false);
  const remove = useAction((certificate: ExternalCertificate) => api.delete<Ok>(`/external-certificates/${certificate.id}`), {
    ok: "Se quitó la constancia.",
    onDone: () => refresh("/people")
  });
  const ask = async (certificate: ExternalCertificate) => {
    const sure = await confirmAction({
      title: `¿Quitar "${certificate.title}" de ${person.name}?`,
      body: "Se borra también su archivo, y no se puede deshacer.",
      confirm: "Quitar constancia",
      danger: true
    });
    if (sure) {
      await remove.run(certificate);
    }
  };
  const add = person.canEdit ? (
    <Button icon={Plus} onClick={() => setAdding(true)}>
      Agregar constancia
    </Button>
  ) : null;
  return (
    <Stack gap={6}>
      <Section title="De TSC" {...(certificates.length > 0 ? { count: certificates.length } : {})}>
        {certificates.length > 0 ? (
          <Card flush>
            <List label={`Constancias de ${person.name}`}>
              {certificates.map((certificate) => (
                <CertificateItem key={certificate.id} certificate={certificate} />
              ))}
            </List>
          </Card>
        ) : (
          <Empty icon={Award} title={`${firstName(person.name)} todavía no tiene constancias`}>
            Le salen solas al acreditar cada curso.
          </Empty>
        )}
      </Section>
      <Section
        title="De otros lugares"
        lead="Las que trae de otra escuela o empresa, como primeros auxilios o manejo de extintores."
        {...(externalCertificates.length > 0 ? { count: externalCertificates.length, action: add } : {})}
      >
        {externalCertificates.length > 0 ? (
          <Stack gap={3}>
            {externalCertificates.map((certificate) => (
              <Card key={certificate.id} flush>
                <List>
                  <ListItem
                    start={<IconTile icon={FileBadge} />}
                    title={certificate.title}
                    detail={
                      <>
                        {certificate.issuer}
                        {certificate.issuedAt ? `, ${dateShort(certificate.issuedAt)}` : ""}
                      </>
                    }
                    status={<Validity until={certificate.validUntil} />}
                    end={
                      person.canEdit ? (
                        <IconButton icon={Trash2} label={`Quitar ${certificate.title}`} busy={remove.busy} onClick={() => void ask(certificate)} />
                      ) : null
                    }
                  />
                </List>
                {certificate.file ? (
                  <div className={styles.attached}>
                    <Files files={[certificate.file]} />
                  </div>
                ) : null}
              </Card>
            ))}
          </Stack>
        ) : (
          <Empty icon={FileBadge} title="Nada por aquí todavía" action={add}>
            {person.canEdit ? "Tómale foto a su diploma o sube el PDF, y queda en su expediente." : "Las agrega quien administra a los colaboradores."}
          </Empty>
        )}
      </Section>
      {adding ? <ExternalCertificateForm person={person} onClose={() => setAdding(false)} /> : null}
    </Stack>
  );
}

function Validity({ until }: { until: string | null }) {
  if (!until) {
    return null;
  }
  const days = daysUntil(until);
  return days < 0 ? (
    <Pill tone="bad">Venció el {dateShort(until)}</Pill>
  ) : (
    <Pill tone={days <= 30 ? "warn" : "ok"}>Vale hasta el {dateShort(until)}</Pill>
  );
}
