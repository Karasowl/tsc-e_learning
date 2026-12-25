"use client";

/** Emitir la constancia de una persona. Si ya tuvo una y se revocó, primero enseña el motivo. */
import { useState } from "react";
import { api } from "@/lib/api";
import type { CertificateRow, CourseRef, PersonRef } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { firstName } from "@/lib/format";
import { confirmAction, toast } from "@/ui";
import { refreshCertificates } from "./words";

type Earned = { person: PersonRef; course: CourseRef; revoked: { folio: string; reason: string | null } | null };

export const issueCertificate = ({ person, course }: Pick<Earned, "person" | "course">) =>
  api.post<CertificateRow>("/certificates", { userId: person.id, courseId: course.id });

export function useIssue({ onDone, onSee }: { onDone?: (row: CertificateRow) => void; /** Para verla desde el aviso. */ onSee?: (row: CertificateRow) => void }) {
  const issue = useAction(issueCertificate, {
    onDone: (row) => {
      refreshCertificates();
      toast.ok(`Ya salió la constancia de ${firstName(row.person.name)}, con folio ${row.folio}.`, onSee && { label: "Verla", run: () => onSee(row) });
      onDone?.(row);
    }
  });
  const [asked, setAsked] = useState<Earned | null>(null);
  const run = async (of: Earned) => {
    const { person, revoked } = of;
    const sure =
      !revoked ||
      (await confirmAction({
        title: `¿Emitir otra constancia a ${person.name}?`,
        body: [
          revoked.reason ? `La anterior, ${revoked.folio}, se revocó por este motivo: "${revoked.reason.replace(/\.$/, "")}".` : `La anterior, ${revoked.folio}, está revocada.`,
          "La nueva sale con otro folio y con el nombre como está escrito aquí. Si el nombre tiene un error, corrígelo primero en su expediente."
        ].join(" "),
        confirm: "Emitir otra"
      }));
    if (sure) {
      setAsked(of);
      await issue.run(of);
    }
  };
  return { run, /** La que se está emitiendo. */ current: issue.busy ? asked : null };
}
