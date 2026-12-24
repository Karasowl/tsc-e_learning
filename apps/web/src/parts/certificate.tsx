"use client";

/** La constancia como se ve en pantalla: papel claro en los dos temas, igual que la impresa. */
import type { CertificateCard } from "@/lib/contract";
import { dateLong, hoursText, listText } from "@/lib/format";
import { cx, Qr } from "@/ui";
import { Shield } from "@/shell/brand";
import styles from "./certificate.module.css";

export type FaceData = Pick<CertificateCard, "folio" | "personName" | "issuedAt" | "validUntil" | "hours" | "topics" | "signatories"> & {
  courseTitle: string;
};

/** Las siglas con guion, como C-TPAT, no se parten en dos renglones. Las más largas sí, para que quepan. */
const CODE = /([A-Z0-9]{1,12}(?:-[A-Z0-9]{1,12})+)/;
export const courseName = (title: string) =>
  title.split(CODE).map((piece, index) =>
    index % 2 === 1 && piece.length <= 12 ? (
      <span key={index} className={styles.code}>
        {piece}
      </span>
    ) : (
      piece
    )
  );

/**
 *   <CertificateFace of={{ ...certificate, courseTitle: certificate.course.title }} verifyUrl={certificate.verifyUrl} />
 *
 * `stamp` cruza la hoja con una palabra: "Revocada", "Vencida".
 */
export function CertificateFace({ of, verifyUrl, stamp }: { of: FaceData; verifyUrl?: string; stamp?: string | undefined }) {
  return (
    <div className={styles.wrap}>
      <article className={cx(styles.face, stamp && styles.void)} aria-label={`Constancia de ${of.personName}, ${of.courseTitle}`}>
        <Corner className={styles.top} />
        <Corner className={styles.bottom} />
        <div className={styles.frame}>
          <header>
            <Shield height={34} />
            <span>
              <strong>TSC</strong>
              Private Security Consulting
            </span>
          </header>
          <p className={styles.kind}>
            <span>Constancia</span>
            {stamp ? <strong className={styles.stamp}>{stamp}</strong> : null}
          </p>
          <p>TSC Private Security Consulting otorga el presente diploma a</p>
          <h2>{of.personName}</h2>
          <p>por acreditar</p>
          <h3>{courseName(of.courseTitle)}</h3>
          <dl>
            <div>
              <dt>Fecha</dt>
              <dd>{dateLong(of.issuedAt)}</dd>
            </div>
            {of.hours ? (
              <div>
                <dt>Duración</dt>
                <dd>{hoursText(of.hours)}</dd>
              </div>
            ) : null}
            <div>
              <dt>{of.validUntil ? "Vale hasta el" : "Vigencia"}</dt>
              <dd>{of.validUntil ? dateLong(of.validUntil) : "No caduca"}</dd>
            </div>
          </dl>
          {of.topics.length > 0 ? <p className={styles.topics}>Temas: {listText(of.topics, 8)}.</p> : null}
          <footer>
            {of.signatories.map((person) => (
              <span key={person.name} className={styles.sign}>
                <strong>{person.name}</strong>
                {person.jobTitle}
              </span>
            ))}
            {verifyUrl ? <Qr value={verifyUrl} size={76} label="Código QR para comprobar esta constancia" /> : null}
          </footer>
          <p className={styles.folio}>Folio {of.folio}</p>
        </div>
      </article>
    </div>
  );
}

/** La esquina del papel. La misma va en la constancia en chico. */
export const Corner = ({ className }: { className: string | undefined }) => (
  <svg className={className} viewBox="0 0 200 150" aria-hidden>
    <path d="M0 0H200L150 50H86L0 136Z" fill="#6f1a24" />
    <path d="M0 0H176L142 34H76L0 110Z" fill="#c99a3f" />
    <path d="M0 0H168L139 29H73L0 102Z" fill="#1b2529" />
  </svg>
);
