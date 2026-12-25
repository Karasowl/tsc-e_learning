"use client";

/** Alguien guardó otro texto en otra ventana: se escoge con cuál se queda la clase, viendo los dos. */
import { useState } from "react";
import { Files } from "lucide-react";
import type { LessonEditor as Lesson } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { Button, Callout, Dialog, RichText, Soft } from "@/ui";

export function LessonClash({
  theirs,
  onLook,
  onTheirs,
  onMine
}: {
  theirs: Lesson;
  /** Trae lo que haya ahora: quien lo cambió pudo seguir escribiendo. */
  onLook: () => Promise<unknown>;
  onTheirs: () => void;
  onMine: () => void;
}) {
  const [open, setOpen] = useState(false);
  const look = useAction(onLook, { onDone: () => setOpen(true) });
  return (
    <>
      <Callout
        tone="warn"
        icon={Files}
        title="El texto de esta clase cambió en otra ventana"
        action={
          <Button busy={look.busy} onClick={() => void look.run()}>
            Ver el otro texto
          </Button>
        }
      >
        Lo que escribiste aquí sigue en la pantalla, pero no se guarda hasta que escojas con cuál te quedas.
      </Callout>
      <Dialog
        open={open}
        size="large"
        title="El texto de la otra ventana"
        lead="El que no escojas se pierde."
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button onClick={onTheirs}>Quedarme con este</Button>
            <Button variant="primary" onClick={onMine}>
              Guardar el mío
            </Button>
          </>
        }
      >
        {theirs.body ? <RichText html={theirs.body} /> : <Soft>Está vacío.</Soft>}
      </Dialog>
    </>
  );
}
