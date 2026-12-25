"use client";

/** Quién firma la constancia de este curso: los de siempre u otros, tres cuando mucho. */
import { useState } from "react";
import { Plus } from "lucide-react";
import type { CourseEditor, Signatory } from "@/lib/contract";
import { refresh, useApi } from "@/lib/data";
import { listText } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Button, Callout, Card, Check, Choice, Loaded, Section, Soft, Stack } from "@/ui";
import { SignatoryDialog } from "../certificates/SignatoryDialog";
import type { CourseEditing } from "./course-editing";

/** Los que caben en la hoja, además de quien dio el curso. */
const MAX = 3;

export const signersText = ({ signatories }: CourseEditor) => (signatories.length > 0 ? listText(signatories.map(({ name }) => name), MAX) : "Los de siempre");

export function CourseSigners({ editing }: { editing: CourseEditing }) {
  const me = useMe();
  return (
    <Section title="Quién firma su constancia" lead="Primero firma quien dio el curso, y después ellos. Lo que cambies vale para las que salgan desde ahora.">
      <Card>{can(me, "CERTIFICATES_DESIGN") ? <Signers editing={editing} /> : <Soft>{signersText(editing.course)}. Los escoge la administración.</Soft>}</Card>
    </Section>
  );
}

function Signers({ editing: { form } }: { editing: CourseEditing }) {
  const signatories = useApi<Signatory[]>("/signatories");
  const chosen = form.values.signatoryIds;
  const [opened, setOpened] = useState(false);
  const [adding, setAdding] = useState(false);
  const own = opened || chosen.length > 0;
  const choose = (signatoryIds: string[]) => form.set({ signatoryIds });
  const full = chosen.length >= MAX;
  return (
    <Loaded of={signatories}>
      {(items) => {
        const usual = items.filter((item) => item.active).map(({ name }) => name);
        const nameOf = (id: string) => items.find((item) => item.id === id)?.name ?? [];
        return (
          <Stack gap={5}>
            <Choice
              label="Quién firma su constancia"
              hideLabel
              columns={2}
              value={own ? "own" : "usual"}
              onChange={(next) => {
                setOpened(next === "own");
                if (next === "usual") {
                  choose([]);
                }
              }}
              options={[
                { value: "usual", label: "Los de siempre", hint: usual.length > 0 ? `${listText(usual, MAX)}.` : "Hoy no hay nadie más que quien dio el curso." },
                { value: "own", label: "Otros, solo en este curso", hint: "Escoges hasta tres." }
              ]}
            />
            {own ? (
              <Stack gap={4}>
                {items.map(({ id, name, jobTitle }) => {
                  const on = chosen.includes(id);
                  return (
                    <Check
                      key={id}
                      label={name}
                      hint={jobTitle}
                      checked={on}
                      disabled={!on && full}
                      onChange={() => choose(on ? chosen.filter((item) => item !== id) : [...chosen, id])}
                    />
                  );
                })}
                <Callout>
                  {chosen.length > 0
                    ? `${chosen.length === 1 ? "Firma" : "Firman, en este orden"}: ${listText(chosen.flatMap(nameOf), MAX)}.${full ? " Ya no caben más." : ""}`
                    : "Escoge al menos a uno. Mientras tanto firman los de siempre."}
                </Callout>
                <div>
                  <Button icon={Plus} disabled={full} onClick={() => setAdding(true)}>
                    Agregar a alguien nuevo
                  </Button>
                </div>
              </Stack>
            ) : null}
            {adding ? (
              <SignatoryDialog
                signatory={null}
                step="data"
                full={false}
                onlyHere
                onClose={() => setAdding(false)}
                onSaved={({ id }) => {
                  refresh("/signatories");
                  if (!chosen.includes(id) && !full) {
                    choose([...chosen, id]);
                  }
                }}
              />
            ) : null}
          </Stack>
        );
      }}
    </Loaded>
  );
}
