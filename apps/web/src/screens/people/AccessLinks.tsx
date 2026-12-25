"use client";

/**
 * Los enlaces de acceso de varias personas, para mandarlos uno por uno o bajarlos en un
 * archivo. Salen al terminar un alta de varias y al pedir enlaces nuevos desde la lista.
 */
import { useState } from "react";
import { Check, Copy, Download, MessageCircle } from "lucide-react";
import { api, saveFile } from "@/lib/api";
import type { AccessLink, PersonRef } from "@/lib/contract";
import { copyText } from "@/lib/copy";
import { asProblem } from "@/lib/data";
import { dateTime, dayKey, plural } from "@/lib/format";
import { Button, Callout, Card, confirmAction, Dialog, IconButton, List, ListItem, Pill, Row, Segments, Stack, toast } from "@/ui";
import { toCsv } from "./csv";

export type PersonLink = Pick<PersonRef, "id" | "name"> & {
  /** Celular o número de empleado, para saber quién es quién en el archivo. */
  detail: string | null;
  access: AccessLink;
};

export function AccessLinks({
  links,
  sent,
  onSent,
  onDownload
}: {
  links: PersonLink[];
  /** A quiénes ya se les mandó. */
  sent: ReadonlySet<string>;
  onSent: (sent: ReadonlySet<string>) => void;
  onDownload?: () => void;
}) {
  const [show, setShow] = useState<"pending" | "all">("all");
  const mark = (id: string) => onSent(new Set(sent).add(id));
  const download = () => {
    const rows = links.map((link) => [link.name, link.detail ?? "", link.access.url, dateTime(link.access.expiresAt), link.access.message]);
    saveFile({
      blob: toCsv([["Nombre", "Celular o número", "Enlace", "Vence", "Mensaje"], ...rows]),
      name: `accesos-${dayKey(new Date())}.csv`
    });
    onDownload?.();
  };
  const shown = show === "all" ? links : links.filter((link) => !sent.has(link.id));
  return (
    <Stack gap={4}>
      <Callout tone="warn" title="Cada enlace abre la cuenta de una sola persona">
        Mándaselo solo a ella, no a un grupo.
      </Callout>
      <Row between>
        <Segments
          label="Cuáles ver"
          value={show}
          onChange={setShow}
          items={[
            { key: "all", label: `Todos (${links.length})` },
            { key: "pending", label: `Sin mandar (${links.length - sent.size})` }
          ]}
        />
        <Button icon={Download} onClick={download}>
          Descargar la lista
        </Button>
      </Row>
      {shown.length > 0 ? (
        <Card flush>
          <List label="Enlaces de acceso">
            {shown.map(({ id, name, detail, access }) => (
              <ListItem
                key={id}
                title={name}
                detail={detail}
                status={
                  sent.has(id) ? (
                    <Pill tone="ok" icon={Check}>
                      Mandado
                    </Pill>
                  ) : null
                }
                end={
                  <Row gap={2} tight>
                    <IconButton
                      boxed
                      icon={Copy}
                      label={`Copiar el mensaje de ${name}`}
                      onClick={() => void copyText(access.message, "Mensaje copiado").then((ok) => ok && mark(id))}
                    />
                    {access.whatsappUrl ? (
                      <Button
                        variant="whatsapp"
                        size="sm"
                        icon={MessageCircle}
                        href={access.whatsappUrl}
                        target="_blank"
                        aria-label={`Mandar por WhatsApp a ${name}`}
                        onClick={() => mark(id)}
                      >
                        Mandar
                      </Button>
                    ) : null}
                  </Row>
                }
              />
            ))}
          </List>
        </Card>
      ) : (
        <Callout tone="ok">Ya mandaste todos.</Callout>
      )}
    </Stack>
  );
}

/** Enlaces nuevos para varias personas que ya están dadas de alta. */
export function useNewLinks() {
  const [links, setLinks] = useState<PersonLink[] | null>(null);
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const open = async (people: Array<Pick<PersonLink, "id" | "name" | "detail">>) => {
    const sure = await confirmAction({
      title: `¿Sacar enlaces nuevos para ${plural(people.length, "persona", "personas")}?`,
      body: people.length === 1 ? "El que ya le habías mandado deja de servir." : "Los que ya les habías mandado dejan de servir.",
      confirm: "Sacar enlaces"
    });
    if (!sure) {
      return;
    }
    const made: PersonLink[] = [];
    const failed: string[] = [];
    // Uno tras otro: son pocos, y así ninguno se pierde si se va la señal a la mitad.
    for (const [index, person] of people.entries()) {
      setProgress({ done: index, total: people.length });
      try {
        made.push({ ...person, access: await api.post<AccessLink>(`/people/${person.id}/access-link`) });
      } catch (error) {
        failed.push(`${person.name}: ${asProblem(error).message}`);
      }
    }
    setProgress(null);
    if (failed.length > 0) {
      toast.error(failed.length === 1 ? failed[0]! : `No salieron ${failed.length} enlaces. ${failed[0]}`);
    }
    if (made.length > 0) {
      setSent(new Set());
      setLinks(made);
    }
  };
  return {
    open,
    progress,
    dialog: links ? (
      <Dialog open size="large" title="Enlaces de acceso" onClose={() => setLinks(null)} footer={<Button onClick={() => setLinks(null)}>Listo</Button>}>
        <AccessLinks links={links} sent={sent} onSent={setSent} />
      </Dialog>
    ) : null
  };
}
