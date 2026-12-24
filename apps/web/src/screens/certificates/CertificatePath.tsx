"use client";

/** En qué va el papel de una constancia, con la fecha de cada paso y el botón para marcar el que sigue. */
import { BadgeCheck, Building2, Check, PenLine, Printer, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { CertificateRow, CertificateStep } from "@/lib/contract";
import { dateShort } from "@/lib/format";
import { Button, confirmAction, cx } from "@/ui";
import styles from "./certificates.module.css";
import { askDelivery } from "./delivery";
import { useTrack } from "./useTrack";
import { markedAt, PAPER, STEP } from "./words";

const NAME: Record<CertificateStep, [string, LucideIcon]> = {
  PRINTED: ["Impresa", Printer],
  SIGNED: ["Firmada", PenLine],
  DELIVERED: ["Entregada", Check],
  CLIENT_SHARED: ["Compartida con el cliente", Building2]
};

export function CertificatePath({ of: row, editable }: { of: CertificateRow; editable: boolean }) {
  const track = useTrack({ quiet: true });
  const next = PAPER.find((step) => !markedAt(row, step));
  const last = [...PAPER].reverse().find((step) => markedAt(row, step));
  const mark = async (step: CertificateStep) => {
    const note = step === "DELIVERED" ? await askDelivery([row]) : "";
    if (note !== null) {
      await track.mark([row], step, note);
    }
  };
  const unmark = async (step: CertificateStep) => {
    const sure =
      step !== "DELIVERED" ||
      !row.deliveryNote ||
      (await confirmAction({ title: "¿Quitar la marca de entregada?", body: `Se borra también la nota: "${row.deliveryNote}".`, confirm: "Quitar la marca" }));
    if (sure) {
      await track.unmark([row], step);
    }
  };
  const step = (key: CertificateStep) => {
    const date = markedAt(row, key);
    const [name, icon] = NAME[key];
    // Se quita de una en una, de la última hacia atrás: así nadie borra de más.
    const removable = key === last || key === "CLIENT_SHARED";
    return (
      <Step key={key} name={name} icon={icon} done={date !== null} detail={date ? [dateShort(date), key === "DELIVERED" && row.deliveryNote].filter(Boolean).join(". ") : null} apart={key === "CLIENT_SHARED"}>
        {!editable ? null : date === null ? (
          <Button
            size="sm"
            // Antes de imprimirla, el botón principal es el de imprimir.
            variant={key === next && row.printedAt ? "primary" : "secondary"}
            busy={track.busy}
            aria-label={`Marcar como ${STEP[key].one}`}
            onClick={() => void mark(key)}
          >
            Marcar
          </Button>
        ) : removable ? (
          <Button size="sm" variant="quiet" busy={track.busy} aria-label={`Quitar la marca de ${STEP[key].one}`} onClick={() => void unmark(key)}>
            Quitar
          </Button>
        ) : null}
      </Step>
    );
  };
  return (
    <ol className={styles.path} aria-label="En qué va">
      <Step name="Emitida" icon={BadgeCheck} done detail={`${dateShort(row.issuedAt)}, ${row.issuedByName ? `por ${row.issuedByName}` : "al acreditar el curso"}`} />
      {/* La revocada ya no avanza: se queda hasta donde llegó. */}
      {[...PAPER, "CLIENT_SHARED" as const].filter((key) => row.status === "ISSUED" || markedAt(row, key)).map(step)}
    </ol>
  );
}

function Step({
  name,
  icon: Icon,
  done,
  detail,
  apart,
  children
}: {
  name: string;
  icon: LucideIcon;
  done: boolean;
  detail: string | null;
  apart?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className={cx(styles.step, done && styles.done, apart && styles.apart)}>
      <span className={styles.mark}>
        <Icon aria-hidden />
      </span>
      <span className={styles.stepText}>
        <strong>{name}</strong>
        <small>{detail ?? "Todavía no"}</small>
      </span>
      {children}
    </li>
  );
}
