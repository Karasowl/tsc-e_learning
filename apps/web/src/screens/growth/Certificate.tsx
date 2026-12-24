"use client";

/**
 * Una constancia: la hoja, sus datos escritos aparte y lo que se hace con ella. La abre su dueño, y
 * también el personal que puede ver a los colaboradores.
 */
import type { ReactNode } from "react";
import type { CertificateCard, MyCertificates } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateLong, listText, percentText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useParams, useTitle } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { CertificateFace } from "@/parts/certificate";
import { Bones, Card, CertificatePill, Facts, Loaded, Page, PageHeader, Split, Stack } from "@/ui";
import { CertificateButtons } from "./CertificateButtons";
import { CertificateStatus } from "./CertificateStatus";
import styles from "./certificates.module.css";

export default function Certificate() {
  const { id = "" } = useParams<"id">();
  const me = useMe();
  const own = useApi<MyCertificates>(me.learns ? "/me/certificates" : null);
  const loaded = useApi<CertificateCard>(`/certificates/${id}`);
  const mine = own.data?.items.find((item) => item.id === id);
  const newest = mine && own.data?.items.find((item) => item.current && item.course.id === mine.course.id);
  // Sin señal abre cualquiera de las suyas, aunque sea la primera vez que la toca en este teléfono.
  const data = loaded.data ?? mine;
  useTitle(data ? `Constancia de ${mine ? data.course.title : data.personName}` : "Constancia");
  return (
    <Page>
      <PageHeader
        back={mine || !can(me, "PEOPLE_VIEW") ? { href: "/constancias", label: "Mis constancias" } : { href: "/gestion/constancias", label: "Constancias" }}
        title="Constancia"
        badge={data ? <CertificatePill of={data} /> : null}
      />
      <Loaded of={{ ...loaded, data }} loading={<Bones rows={1} height={520} />}>
        {(certificate) => <Sheet certificate={certificate} notice={<CertificateStatus certificate={certificate} mine={Boolean(mine)} newest={newest} />} />}
      </Loaded>
    </Page>
  );
}

function Sheet({ certificate, notice }: { certificate: CertificateCard; notice: ReactNode }) {
  const wide = useMedia("(min-width: 1024px)");
  const { status, current, daysLeft, course, verifyUrl } = certificate;
  const revoked = status === "REVOKED";
  const expired = daysLeft !== null && daysLeft < 0;
  const face = <CertificateFace of={{ ...certificate, courseTitle: course.title }} verifyUrl={verifyUrl} stamp={revoked ? "Revocada" : expired ? "Vencida" : undefined} />;
  // Si venció o hay una más nueva, lo principal es lo que dice el aviso de arriba.
  const main = current && !expired;
  const buttons = revoked ? null : <CertificateButtons certificate={certificate} main={main} docked={main && !wide} />;
  const details = <Details certificate={certificate} />;
  return wide ? (
    <Split
      sticky
      width={328}
      side={
        <Stack gap={5}>
          {buttons}
          {details}
        </Stack>
      }
    >
      <Stack gap={5}>
        {notice}
        {face}
      </Stack>
    </Split>
  ) : (
    <Stack gap={5}>
      {notice}
      {face}
      {buttons}
      {details}
    </Stack>
  );
}

/** Lo importante, escrito aparte: se lee sin acercarse y se dicta sin buscarlo en la hoja. */
function Details({ certificate }: { certificate: CertificateCard }) {
  const { status, personName, course, folio, validUntil, daysLeft, issuedAt, hours, scorePercent, topics, signatories } = certificate;
  const until: [string, string] =
    status === "REVOKED"
      ? ["Vigencia", "Revocada"]
      : validUntil
        ? [daysLeft !== null && daysLeft < 0 ? "Valió hasta" : "Vale hasta", dateLong(validUntil)]
        : ["Vigencia", "No caduca"];
  return (
    <Card className={styles.details ?? ""}>
      <h2>{personName}</h2>
      <p>Acreditó {course.title}</p>
      <Facts
        items={[
          ["Folio", <span key="folio" className="mono">{folio}</span>],
          until,
          ["Emitida", dateLong(issuedAt)],
          ["Duración", hours ? plural(hours, "hora", "horas") : null],
          ["Calificación", scorePercent === null ? null : percentText(scorePercent)]
        ]}
      />
      {topics.length > 0 ? <p>Temas: {listText(topics, topics.length)}.</p> : null}
      {signatories.length > 0 ? <p>Firman: {listText(signatories.map(({ name }) => name), signatories.length)}.</p> : null}
    </Card>
  );
}
