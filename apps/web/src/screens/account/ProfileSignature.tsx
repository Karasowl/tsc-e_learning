"use client";

/** La firma de quien da capacitación. Se dibuja aquí y sale en las constancias. */
import { useState } from "react";
import { PenLine, Signature } from "lucide-react";
import { api, fileUrl, upload } from "@/lib/api";
import type { Me } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { keepMe, useMe } from "@/lib/session";
import { Button, Buttons, Card, confirmAction, Dialog, Problem, Section, SignaturePad } from "@/ui";
import styles from "./profile.module.css";

export function ProfileSignature() {
  const me = useMe();
  const [drawing, setDrawing] = useState(false);
  const remove = useAction(() => api.delete<Me>("/me/signature"), { ok: "Quitamos tu firma.", onDone: keepMe });
  const url = fileUrl(me.signatureUrl);
  const askRemove = async () => {
    const sure = await confirmAction({
      title: "¿Quitar tu firma?",
      body: "Las constancias nuevas van a salir sin ella, para firmarse a mano. Las que ya se emitieron la conservan.",
      confirm: "Quitar firma",
      danger: true
    });
    if (sure) {
      void remove.run();
    }
  };
  return (
    <Section title="Tu firma" icon={Signature} lead="Sale en las constancias de los cursos y la capacitación que das.">
      <Card>
        <div className={styles.signature}>
          {url ? <img src={url} alt="Tu firma guardada" /> : <p>Todavía no la tienes. Mientras tanto, las constancias salen para firmarse a mano.</p>}
          <Buttons>
            <Button icon={PenLine} onClick={() => setDrawing(true)}>
              {url ? "Cambiar firma" : "Dibujar mi firma"}
            </Button>
            {url ? (
              <Button variant="quiet" busy={remove.busy} onClick={() => void askRemove()}>
                Quitar
              </Button>
            ) : null}
          </Buttons>
        </div>
      </Card>
      {drawing ? <SignatureDialog replaces={Boolean(url)} onClose={() => setDrawing(false)} /> : null}
    </Section>
  );
}

function SignatureDialog({ replaces, onClose }: { replaces: boolean; onClose: () => void }) {
  const [drawn, setDrawn] = useState(false);
  const save = useAction((image: Blob) => upload<Me>("/me/signature", image), {
    inline: true,
    ok: "Firma guardada.",
    onDone: (next) => {
      keepMe(next);
      onClose();
    }
  });
  return (
    <Dialog
      open
      title="Dibuja tu firma"
      lead={`Hazla grande, como en papel.${replaces ? " Las constancias que ya se emitieron conservan la anterior." : ""}`}
      dirty={drawn}
      onClose={onClose}
    >
      <div className={styles.draw}>
        <SignaturePad busy={save.busy} onDraw={setDrawn} onSave={(image) => void save.run(image)} />
        <Problem of={save.problem} />
      </div>
    </Dialog>
  );
}
