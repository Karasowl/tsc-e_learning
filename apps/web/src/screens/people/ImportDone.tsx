"use client";

/** Último paso: quiénes quedaron de alta, sus enlaces y los renglones que faltan. */
import { ListRestart, Users } from "lucide-react";
import { listText, plural } from "@/lib/format";
import { Button, Buttons, Callout, Section, Stack } from "@/ui";
import { AccessLinks } from "./AccessLinks";
import type { Saved } from "./Import";
import type { Draft } from "./import-draft";

export function ImportDone({
  saved: { links, updated, rest },
  sent,
  onSent,
  onDownload,
  fixing,
  onFix,
  onRestart
}: {
  saved: Saved;
  sent: ReadonlySet<string>;
  onSent: (sent: ReadonlySet<string>) => void;
  onDownload: () => void;
  fixing: boolean;
  onFix: (draft: Draft) => void;
  onRestart: () => void;
}) {
  const how =
    links.length === 1
      ? "Ya tiene los cursos que le tocan. Para entrar, abre su enlace y pone su contraseña."
      : "Ya tienen los cursos que les tocan. Para entrar, cada quien abre su enlace y pone su contraseña.";
  const changed = updated > 0 ? `${plural(updated, "persona quedó", "personas quedaron")} con sus datos al día.` : null;
  return (
    <Stack gap={6}>
      {links.length + updated > 0 ? (
        <Callout tone="ok" title={links.length > 0 ? plural(links.length, "persona ya está de alta", "personas ya están de alta") : changed}>
          {links.length > 0 ? [how, changed].filter(Boolean).join(" ") : null}
        </Callout>
      ) : null}
      {rest ? (
        <Callout
          tone="warn"
          title={plural(rest.rows.length, "renglón no se guardó", "renglones no se guardaron")}
          action={
            <Button size="sm" busy={fixing} onClick={() => onFix(rest.draft)}>
              Corregir lo que falta
            </Button>
          }
        >
          {listText(rest.rows.map((row) => row.cells.name || `Renglón ${row.row}`))}.
        </Callout>
      ) : null}
      {links.length > 0 ? (
        <Section title="Manda su enlace a cada quien">
          <AccessLinks links={links} sent={sent} onSent={onSent} onDownload={onDownload} />
        </Section>
      ) : null}
      <Buttons>
        <Button icon={Users} href="/gestion/personas">
          Ver colaboradores
        </Button>
        <Button icon={ListRestart} onClick={onRestart}>
          Dar de alta otra lista
        </Button>
      </Buttons>
    </Stack>
  );
}
