/** El camino del papel y cómo se dice cada paso. */
import type { CertificateRow, CertificateStep } from "@/lib/contract";
import { refresh } from "@/lib/data";

/** Se imprime, se firma y se entrega, en ese orden. Compartirla con el cliente va aparte. */
export const PAPER = ["PRINTED", "SIGNED", "DELIVERED"] as const satisfies CertificateStep[];

export const STEP: Record<CertificateStep, { one: string; many: string }> = {
  PRINTED: { one: "impresa", many: "impresas" },
  SIGNED: { one: "firmada", many: "firmadas" },
  DELIVERED: { one: "entregada", many: "entregadas" },
  CLIENT_SHARED: { one: "compartida con el cliente", many: "compartidas con el cliente" }
};

/** Cuándo se marcó ese paso. Null si todavía no. */
export const markedAt = (row: CertificateRow, step: CertificateStep) =>
  ({ PRINTED: row.printedAt, SIGNED: row.signedAt, DELIVERED: row.deliveredAt, CLIENT_SHARED: row.clientSharedAt })[step];

/** Los pasos que se marcan junto con ese: para entregarla tuvo que imprimirse y firmarse. */
export const stepsUpTo = (step: CertificateStep): CertificateStep[] =>
  step === "CLIENT_SHARED" ? [step] : PAPER.slice(0, PAPER.indexOf(step) + 1);

/** Lo que cambia en otras pantallas al emitir, marcar o revocar. */
export const refreshCertificates = () => refresh("/certificates", "/people", "/dashboard");
