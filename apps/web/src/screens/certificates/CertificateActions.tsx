"use client";

/** Lo que se puede hacer con varias constancias a la vez: imprimirlas y anotar en qué van. */
import { useState } from "react";
import { Building2, Check, ChevronDown, PenLine, Printer, Undo2 } from "lucide-react";
import type { CertificateRow, CertificateStep } from "@/lib/contract";
import { plural } from "@/lib/format";
import { BulkBar, Button, Choice, Dialog, Menu } from "@/ui";
import { askDelivery } from "./delivery";
import { usePrint } from "./usePrint";
import { useTrack } from "./useTrack";
import { markedAt, PAPER, STEP } from "./words";

export function CertificateActions({ rows, onClear, onKeep }: { rows: CertificateRow[]; onClear: () => void; onKeep: (rows: CertificateRow[]) => void }) {
  const [unmarking, setUnmarking] = useState(false);
  const track = useTrack();
  const print = usePrint({ onMarked: onClear, onDropped: onKeep });
  const mark = async (step: CertificateStep) => {
    const note = step === "DELIVERED" ? await askDelivery(rows) : "";
    if (note !== null && (await track.mark(rows, step, note))) {
      onClear();
    }
  };
  const marked = rows.some((row) => row.printedAt || row.clientSharedAt);
  return (
    <>
      <BulkBar count={rows.length} noun={["constancia escogida", "constancias escogidas"]} onClear={onClear}>
        <Button size="sm" variant="primary" icon={Printer} busy={print.busy} onClick={() => void print.run(rows)}>
          Imprimir
        </Button>
        <Menu
          label="Marcar las escogidas"
          trigger={(props) => (
            <Button size="sm" iconEnd={ChevronDown} busy={track.busy} {...props}>
              Marcar
            </Button>
          )}
          items={[
            { label: "Impresas", icon: Printer, onSelect: () => void mark("PRINTED") },
            { label: "Firmadas", hint: "También como impresas", icon: PenLine, onSelect: () => void mark("SIGNED") },
            { label: "Entregadas", hint: "También como impresas y firmadas", icon: Check, onSelect: () => void mark("DELIVERED") },
            "line",
            { label: "Compartidas con el cliente", icon: Building2, onSelect: () => void mark("CLIENT_SHARED") },
            ...(marked ? ["line" as const, { label: "Quitar una marca", icon: Undo2, onSelect: () => setUnmarking(true) }] : [])
          ]}
        />
      </BulkBar>
      {print.dialog}
      {unmarking ? (
        <UnmarkDialog
          rows={rows}
          onClose={() => setUnmarking(false)}
          onDone={() => {
            setUnmarking(false);
            onClear();
          }}
        />
      ) : null}
    </>
  );
}

/** Se pregunta cuál, y se dice qué más se va con ella. */
function UnmarkDialog({ rows, onClose, onDone }: { rows: CertificateRow[]; onClose: () => void; onDone: () => void }) {
  const track = useTrack();
  const count = (step: CertificateStep) => rows.filter((row) => markedAt(row, step)).length;
  const steps = [...PAPER, "CLIENT_SHARED" as const].filter((step) => count(step) > 0);
  const [step, setStep] = useState<CertificateStep | null>(steps.length === 1 ? (steps[0] ?? null) : null);
  const hint = (item: CertificateStep) => {
    const later = item === "CLIENT_SHARED" ? [] : PAPER.slice(PAPER.indexOf(item) + 1).filter((next) => count(next) > 0);
    return [
      `La ${count(item) === 1 ? "tiene" : "tienen"} ${count(item)} de ${plural(rows.length, "escogida", "escogidas")}.`,
      later.length > 0 ? `Se quita también la de ${later.map((next) => STEP[next].one).join(" y la de ")}.` : ""
    ]
      .filter(Boolean)
      .join(" ");
  };
  return (
    <Dialog
      open
      size="small"
      title="¿Qué marca les quitas?"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" disabled={!step} busy={track.busy} onClick={() => step && void track.unmark(rows, step).then((done) => done !== undefined && onDone())}>
            Quitar la marca
          </Button>
        </>
      }
    >
      <Choice
        hideLabel
        label="Marca"
        value={step}
        onChange={setStep}
        options={steps.map((item) => ({ value: item, label: item === "CLIENT_SHARED" ? "Compartida con el cliente" : `Marca de ${STEP[item].one}`, hint: hint(item) }))}
      />
    </Dialog>
  );
}
