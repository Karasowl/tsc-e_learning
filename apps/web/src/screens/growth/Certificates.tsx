"use client";

/** Mis constancias. Primero las que valen hoy, que son las que se enseñan. Aparte, las demás. */
import { Award, BadgeCheck, CalendarClock, CalendarX, ExternalLink, FileBadge } from "lucide-react";
import { fileUrl } from "@/lib/api";
import type { CertificateCard, ExternalCertificate, MyCertificates } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateLong, dateShort, daysUntil } from "@/lib/format";
import { CertificateItem } from "@/parts/rows";
import { Bones, Button, Card, CertificatePill, Empty, IconTile, List, ListItem, Loaded, Page, PageHeader, Pill, Section, Stack, useQrReady } from "@/ui";
import { Diploma } from "./Diploma";
import { HowToEarn } from "./HowToEarn";
import { RenewButton, useRenewable } from "./RenewButton";
import styles from "./certificates.module.css";

export default function Certificates() {
  const certificates = useApi<MyCertificates>("/me/certificates");
  useQrReady();
  return (
    <Page>
      <PageHeader title="Mis constancias" />
      <Loaded of={certificates} loading={<Bones rows={2} height={260} />} empty={({ items, external }) => items.length + external.length === 0 && <HowToEarn />}>
        {(data) => <Groups {...data} />}
      </Loaded>
    </Page>
  );
}

const isExpired = ({ daysLeft }: CertificateCard) => daysLeft !== null && daysLeft < 0;
/** La que vence antes va primero, porque es la que pide hacer algo. */
const byDaysLeft = (a: CertificateCard, b: CertificateCard) => (a.daysLeft ?? Number.MAX_SAFE_INTEGER) - (b.daysLeft ?? Number.MAX_SAFE_INTEGER);

function pastWords(past: CertificateCard[]): { title: string; lead: string } {
  const revoked = past.filter(({ status }) => status === "REVOKED").length;
  if (revoked === 0) {
    return { title: "Anteriores", lead: "Ya tienes una más nueva del mismo curso." };
  }
  return revoked === past.length
    ? { title: "Revocadas", lead: "Abre cada una para ver por qué ya no vale." }
    : { title: "Anteriores y revocadas", lead: "Ya tienes una más nueva del mismo curso, o TSC la revocó." };
}

function Groups({ items, external }: MyCertificates) {
  const latest = items.filter(({ current, status }) => current && status === "ISSUED").sort(byDaysLeft);
  const valid = latest.filter((certificate) => !isExpired(certificate));
  const expired = latest.filter(isExpired);
  const past = items.filter((certificate) => !latest.includes(certificate));
  return (
    <Stack gap={8}>
      {valid.length > 0 ? (
        <Section title="Vigentes" count={valid.length} lead="Cada una trae un código QR para comprobar que es auténtica.">
          <ul className={styles.diplomas} aria-label="Constancias vigentes">
            {valid.map((certificate) => (
              <Diploma key={certificate.id} certificate={certificate} />
            ))}
          </ul>
        </Section>
      ) : (
        <Empty icon={Award} title="Hoy no tienes ninguna vigente" action={<Button href="/cursos">Ver mis cursos</Button>}>
          Te sale una cada vez que acreditas un curso.
        </Empty>
      )}
      {expired.length > 0 ? (
        <Section title="Vencidas" count={expired.length} lead="Vuelve a tomar el curso para estar al día.">
          <Stack gap={3}>
            {expired.map((certificate) => (
              <Expired key={certificate.id} certificate={certificate} />
            ))}
          </Stack>
        </Section>
      ) : null}
      {external.length > 0 ? <External items={external} /> : null}
      {past.length > 0 ? (
        <Section count={past.length} {...pastWords(past)}>
          <Card flush>
            <List>
              {past.map((certificate) => (
                <CertificateItem key={certificate.id} certificate={certificate} />
              ))}
            </List>
          </Card>
        </Section>
      ) : null}
    </Stack>
  );
}

function Expired({ certificate }: { certificate: CertificateCard }) {
  const { id, course, validUntil } = certificate;
  const renewable = useRenewable(course.id);
  return (
    <Card flush>
      <List>
        <ListItem
          start={<IconTile icon={Award} />}
          title={course.title}
          detail={validUntil ? `Valió hasta el ${dateLong(validUntil)}` : null}
          status={<CertificatePill of={certificate} />}
          href={`/constancias/${id}`}
        />
      </List>
      {renewable ? (
        <div className={styles.action}>
          <RenewButton course={renewable} />
        </div>
      ) : null}
    </Card>
  );
}

function External({ items }: { items: ExternalCertificate[] }) {
  return (
    <Section title="De otros lugares" count={items.length} lead="Las que trajiste de otra escuela o empresa y TSC guardó en tu expediente.">
      <Stack gap={3}>
        {items.map(({ id, title, issuer, issuedAt, validUntil, file }) => (
          <Card key={id} flush>
            <List>
              <ListItem
                start={<IconTile icon={FileBadge} />}
                title={title}
                detail={[issuer, issuedAt && dateShort(issuedAt)].filter(Boolean).join(", ")}
                status={validUntil ? <Validity until={validUntil} /> : null}
              />
            </List>
            {file ? (
              <div className={styles.action}>
                <Button iconEnd={ExternalLink} href={fileUrl(file.url)} target="_blank">
                  Ver documento
                </Button>
              </div>
            ) : null}
          </Card>
        ))}
      </Stack>
    </Section>
  );
}

function Validity({ until }: { until: string }) {
  const days = daysUntil(until);
  if (days < 0) {
    return (
      <Pill tone="bad" icon={CalendarX}>
        Venció el {dateShort(until)}
      </Pill>
    );
  }
  return (
    <Pill tone={days <= 30 ? "warn" : "ok"} icon={days <= 30 ? CalendarClock : BadgeCheck}>
      Vale hasta el {dateShort(until)}
    </Pill>
  );
}
