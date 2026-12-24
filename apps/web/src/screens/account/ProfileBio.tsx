"use client";

/** La presentación de quien da cursos: la leen los colaboradores en la ficha de cada uno. */
import { useState } from "react";
import { MessageSquareText, PenLine } from "lucide-react";
import { api } from "@/lib/api";
import type { Me } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { keepMe, useMe } from "@/lib/session";
import { Button, Buttons, Card, Dialog, Problem, Section, TextArea } from "@/ui";
import styles from "./profile.module.css";

const MAX = 500;

export function ProfileBio() {
  const { bio } = useMe();
  const [writing, setWriting] = useState(false);
  return (
    <Section title="Tu presentación" icon={MessageSquareText} lead="La leen los colaboradores en los cursos que das.">
      <Card>
        <div className={styles.bio}>
          <p>{bio ?? "Todavía no la escribes. Dos o tres líneas bastan: qué has hecho y en qué los puedes ayudar."}</p>
          <Buttons>
            <Button icon={PenLine} onClick={() => setWriting(true)}>
              {bio ? "Cambiar presentación" : "Escribir presentación"}
            </Button>
          </Buttons>
        </div>
      </Card>
      {writing ? <BioDialog bio={bio ?? ""} onClose={() => setWriting(false)} /> : null}
    </Section>
  );
}

function BioDialog({ bio, onClose }: { bio: string; onClose: () => void }) {
  const [text, setText] = useState(bio);
  const clean = text.trim();
  const dirty = clean !== bio;
  const save = useAction(() => api.put<Me>("/me", { bio: clean || null }), {
    inline: true,
    ok: clean ? "Presentación guardada." : "Quitamos tu presentación.",
    onDone: (next) => {
      keepMe(next);
      onClose();
    }
  });
  return (
    <Dialog
      open
      title="Tu presentación"
      lead="Escribe como si te presentaras el primer día de clase."
      dirty={dirty && !save.busy}
      onClose={onClose}
      onSubmit={() => (dirty ? void save.run() : onClose())}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" busy={save.busy}>
            Guardar
          </Button>
        </>
      }
    >
      <div className={styles.fields}>
        <TextArea
          label="Presentación"
          hint={`Hasta ${MAX} letras.`}
          rows={5}
          maxLength={MAX}
          autoFocus
          value={text}
          onChange={setText}
          error={save.fields.bio}
        />
        {save.fields.bio ? null : <Problem of={save.problem} />}
      </div>
    </Dialog>
  );
}
