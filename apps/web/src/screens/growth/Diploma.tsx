/** Una constancia en chico, con los colores del papel: se reconoce de lejos y se toca para abrir la hoja completa. */
import type { CertificateCard } from "@/lib/contract";
import { dateLong } from "@/lib/format";
import { Link } from "@/lib/router";
import { Corner } from "@/parts/certificate";
import { courseName } from "@/parts/course";
import { Shield } from "@/shell/brand";
import { CertificatePill } from "@/ui";
import { RenewButton, useRenewable } from "./RenewButton";
import styles from "./certificates.module.css";

export function Diploma({ certificate }: { certificate: CertificateCard }) {
  const { id, course, personName, validUntil, folio } = certificate;
  const renewable = useRenewable(course.id);
  return (
    <li className={styles.diploma}>
      <Link href={`/constancias/${id}`}>
        <Paper title={course.title} name={personName} />
        <div className={styles.until}>
          <CertificatePill of={certificate} />
          <strong>{validUntil ? `Vale hasta el ${dateLong(validUntil)}` : "No caduca"}</strong>
          <small>Folio {folio}</small>
        </div>
      </Link>
      {renewable ? (
        <div className={styles.action}>
          <RenewButton course={renewable} />
        </div>
      ) : null}
    </li>
  );
}

export const Paper = ({ title, name }: { title: string; name: string }) => (
  <div className={styles.paper}>
    <Corner className={styles.corner} />
    <Corner className={styles.corner} />
    <Shield height={26} />
    <small>Constancia</small>
    <h3>{courseName(title)}</h3>
    <p>{name}</p>
  </div>
);
