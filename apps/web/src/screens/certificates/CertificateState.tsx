/** El estado y la vigencia de una constancia, igual en la lista que en su detalle. */
import type { CertificateRow } from "@/lib/contract";
import { dateShort } from "@/lib/format";
import { CertificatePill, StagePill } from "@/ui";

/** En qué va el papel. La revocada ya no va a ningún lado. */
export const CertificateState = ({ of: row }: { of: CertificateRow }) => (row.status === "REVOKED" ? <CertificatePill of={row} /> : <StagePill of={row.stage} />);

/** Hasta cuándo vale, o por qué ya no. `late` va en rojo. */
export function validity(row: CertificateRow): { text: string; late: boolean } {
  if (row.status === "REVOKED") {
    return { text: row.revokedAt ? `Revocada el ${dateShort(row.revokedAt)}` : "Revocada", late: false };
  }
  if (!row.validUntil || row.daysLeft === null) {
    return { text: "No vence", late: false };
  }
  if (row.daysLeft < 0) {
    return { text: `Venció el ${dateShort(row.validUntil)}`, late: row.current };
  }
  return { text: `Vale hasta el ${dateShort(row.validUntil)}`, late: false };
}
