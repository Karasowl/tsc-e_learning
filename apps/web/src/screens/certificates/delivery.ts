/** Al entregarlas se puede anotar quién las recibió. Null si la persona se arrepiente. */
import type { CertificateRow } from "@/lib/contract";
import { firstName, plural } from "@/lib/format";
import { askText } from "@/ui";

export function askDelivery(rows: CertificateRow[]): Promise<string | null> {
  const [only] = rows.length === 1 ? rows : [];
  const early = rows.filter((row) => !row.signedAt).length;
  return askText({
    title: only ? `¿Ya se le entregó a ${firstName(only.person.name)}?` : `¿Ya se entregaron ${plural(rows.length, "constancia", "constancias")}?`,
    ...(early > 0 ? { body: only ? "Va a quedar también como impresa y firmada." : "Van a quedar también como impresas y firmadas." } : {}),
    label: "Nota",
    hint: "Quién la recibió o en dónde se dejó.",
    optional: true,
    maxLength: 300,
    confirm: only ? "Marcar como entregada" : "Marcar como entregadas"
  });
}
