"use client";

/** El avance de emitir muchas y, al terminar, qué salió, qué no y el paso que sigue: imprimirlas. */
import { Printer } from "lucide-react";
import { numberText, plural } from "@/lib/format";
import { Button, Callout, Dialog, List, ListItem, Meter, Stack } from "@/ui";
import type { Issuing } from "./useIssueMany";
import { usePrint } from "./usePrint";

const PRINT_MAX = 100;

export function IssuingDialog({ of: { working, total, issued, failed, halted }, onStop, onClose }: { of: Issuing; onStop: () => void; onClose: () => void }) {
  const print = usePrint({ onMarked: onClose });
  const done = issued.length + failed.length;
  if (working) {
    return (
      <Dialog open size="small" title="Emitiendo constancias" onClose={onStop} footer={<Button onClick={onStop}>Detener</Button>}>
        <Stack gap={3}>
          <Meter value={total === 0 ? 100 : (done / total) * 100} label={`${numberText(done)} de ${numberText(total)}`} text={null} thick />
          <p>Deja esta ventana abierta hasta que termine. A cada persona le llega el aviso de la suya.</p>
        </Stack>
      </Dialog>
    );
  }
  const left = total - done;
  return (
    <Dialog
      open
      size="small"
      title={issued.length === 0 ? "No salió ninguna" : issued.length === 1 ? "Salió 1 constancia" : `Salieron ${plural(issued.length, "constancia", "constancias")}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Listo</Button>
          {issued.length > PRINT_MAX ? (
            <Button variant="primary" icon={Printer} href="/gestion/constancias?stage=ISSUED">
              Ir a imprimirlas
            </Button>
          ) : issued.length > 0 ? (
            <Button variant="primary" icon={Printer} busy={print.busy} onClick={() => void print.run(issued)}>
              {issued.length === 1 ? "Imprimirla" : "Imprimirlas"}
            </Button>
          ) : null}
        </>
      }
    >
      <Stack gap={4}>
        {left > 0 ? (
          <Callout tone="warn" title={left === 1 ? "Faltó 1" : `Faltaron ${numberText(left)}`}>
            {halted === "STOPPED" || !halted ? "Las detuviste antes de terminar." : halted.message} Siguen en Por emitir.
          </Callout>
        ) : null}
        {failed.length > 0 ? (
          <Stack gap={2}>
            <p>{failed.length === 1 ? "Esta no se pudo emitir:" : `Estas ${failed.length} no se pudieron emitir:`}</p>
            <List label="No se pudieron emitir">
              {failed.map(({ item, message }) => (
                <ListItem key={`${item.person.id}-${item.course.id}`} title={item.person.name} detail={message} />
              ))}
            </List>
          </Stack>
        ) : left === 0 ? (
          <p>{issued.length === 1 ? "Ya tiene su aviso y la puede ver en su teléfono." : "Cada quien ya tiene su aviso y la puede ver en su teléfono."}</p>
        ) : null}
      </Stack>
      {print.dialog}
    </Dialog>
  );
}
