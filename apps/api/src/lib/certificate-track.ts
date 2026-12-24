/** El camino del papel: se imprime, se firma y se entrega. Aparte, se comparte con el cliente. */
import type { Prisma } from "@prisma/client";
import type { CertificateStep } from "../contract.js";
import type { Db } from "./notify.js";
import { listText, sentence } from "./text.js";
import { formatShortDate } from "./time.js";
import type { CertificateData } from "./views.js";

const PAPER = ["PRINTED", "SIGNED", "DELIVERED"] as const;

/** Dónde se guarda cada paso y cómo se dice de una y de varias. */
const STEPS = {
  PRINTED: { column: "printedAt", one: "impresa", many: "impresas" },
  SIGNED: { column: "signedAt", one: "firmada", many: "firmadas" },
  DELIVERED: { column: "deliveredAt", one: "entregada", many: "entregadas" },
  CLIENT_SHARED: { column: "clientSharedAt", one: "compartida con el cliente", many: "compartidas con el cliente" }
} as const satisfies Record<CertificateStep, { column: keyof CertificateData; one: string; many: string }>;

const NOT_DELIVERED = { deliveredAt: null, deliveredById: null, deliveryNote: null };

/** Al quitar un paso se quitan los que van después: sin firmar no pudo entregarse. */
const CLEARED = {
  PRINTED: { printedAt: null, signedAt: null, ...NOT_DELIVERED },
  SIGNED: { signedAt: null, ...NOT_DELIVERED },
  DELIVERED: NOT_DELIVERED,
  CLIENT_SHARED: { clientSharedAt: null }
} satisfies Record<CertificateStep, Prisma.CertificateUpdateManyMutationInput>;

/** Marca ese paso y los que falten antes. Lo ya marcado conserva su fecha. Devuelve las que cambiaron. */
export async function markStep(
  tx: Db,
  ids: string[],
  step: CertificateStep,
  by: { userId: string; note: string | null; now: Date }
): Promise<string[]> {
  const steps: CertificateStep[] = step === "CLIENT_SHARED" ? [step] : PAPER.slice(0, PAPER.indexOf(step) + 1);
  let changed: Array<{ id: string }> = [];
  for (const item of steps) {
    const { column } = STEPS[item];
    changed = await tx.certificate.updateManyAndReturn({
      where: { id: { in: ids }, status: "ISSUED", [column]: null },
      data: { [column]: by.now, ...(item === "DELIVERED" ? { deliveredById: by.userId, deliveryNote: by.note } : {}) },
      select: { id: true }
    });
  }
  return changed.map((row) => row.id);
}

/** Quita la marca de ese paso. Devuelve las que cambiaron. */
export async function undoStep(tx: Db, ids: string[], step: CertificateStep): Promise<string[]> {
  const changed = await tx.certificate.updateManyAndReturn({
    where: { id: { in: ids }, status: "ISSUED", [STEPS[step].column]: { not: null } },
    data: CLEARED[step],
    select: { id: true }
  });
  return changed.map((row) => row.id);
}

/** Cómo se nombra una constancia en la bitácora. */
export const certificateLabel = (row: CertificateData): string =>
  `la constancia de "${row.course.title}" de ${row.user.displayName}, folio ${row.folio}`;

/** Lo que se hizo, para la bitácora. `rows` son las que cambiaron, como estaban antes. */
export function trackSummary(rows: CertificateData[], step: CertificateStep, undo: boolean, note: string | null): string {
  const { column, one, many } = STEPS[step];
  const [only] = rows.length === 1 ? rows : [];
  const which = only ? certificateLabel(only) : `${rows.length} constancias: ${listText(rows.map((row) => row.folio), 5)}`;
  if (undo) {
    const since = only?.[column];
    return `Quitó la marca de ${only ? one : many}${since ? `, puesta el ${formatShortDate(since)},` : ""} a ${which}.`;
  }
  return `Marcó como ${only ? one : many} ${which}.${step === "DELIVERED" && note ? ` Nota: ${sentence(note)}` : ""}`;
}
