"use client";

/** Un anuncio ya publicado: qué dice, a cuántos les llegó y cuántos lo leyeron. Solo se le corrige el texto. */
import { useState } from "react";
import { PenLine, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { AnnouncementInput, AnnouncementRow } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { useForm } from "@/lib/form";
import { dateTime } from "@/lib/format";
import { withLinks } from "@/parts/links";
import { Button, Callout, Dialog, Menu, Meter, Problem, Stack, TextArea, TextField } from "@/ui";
import { peopleText, readText, refreshAnnouncements, SCOPE } from "./announcement-words";
import styles from "./announcements.module.css";

export function AnnouncementDetail({ row, onClose, onRemove }: { row: AnnouncementRow; onClose: () => void; onRemove: () => void }) {
  const [correcting, setCorrecting] = useState(false);
  if (correcting) {
    return <Correct row={row} onClose={() => setCorrecting(false)} />;
  }
  const { title, body, scope, scopeLabel, authorName, date, reached, read, canEdit } = row;
  return (
    <Dialog
      open
      title={title}
      lead={[scope === "GLOBAL" ? "Para todos" : `${SCOPE[scope].kind} ${scopeLabel}`, authorName, dateTime(date)].filter(Boolean).join(" · ")}
      onClose={onClose}
      footer={
        <>
          {canEdit ? (
            <span className={styles.more}>
              <Menu
                boxed
                label="Más acciones"
                items={[
                  { label: "Corregir el texto", icon: PenLine, onSelect: () => setCorrecting(true) },
                  "line",
                  { label: "Borrar anuncio", icon: Trash2, danger: true, onSelect: onRemove }
                ]}
              />
            </span>
          ) : null}
          <Button onClick={onClose}>Cerrar</Button>
        </>
      }
    >
      <Stack gap={5}>
        {reached > 0 ? (
          <Meter thick tone="blue" value={(read / reached) * 100} label={readText(row)} text={null} detail={`Le llegó a ${peopleText(reached)}.`} />
        ) : (
          <Callout tone="warn" title="No le llegó a nadie">
            Cuando se publicó no había nadie con cuenta activa ahí.
          </Callout>
        )}
        <p className={styles.text}>{withLinks(body)}</p>
      </Stack>
    </Dialog>
  );
}

function Correct({ row, onClose }: { row: AnnouncementRow; onClose: () => void }) {
  const form = useForm({ title: row.title, body: row.body });
  const title = form.values.title.trim();
  const body = form.values.body.trim();
  const save = useAction(
    () => {
      const { scope, courseId, serviceId } = row;
      const input: AnnouncementInput = { title, body, scope, courseId, serviceId, publish: true };
      return api.put<AnnouncementRow>(`/announcements/${row.id}`, input);
    },
    {
      ok: "Anuncio corregido.",
      inline: true,
      onDone: () => {
        refreshAnnouncements();
        onClose();
      }
    }
  );
  return (
    <Dialog
      open
      title="Corregir anuncio"
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => title && body && void save.run()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy} disabled={!form.dirty}>
            Guardar cambios
          </Button>
        </>
      }
    >
      <Stack gap={4}>
        <TextField label="Título" {...form.field("title")} error={save.fields.title ?? (title ? undefined : "Escribe el título.")} />
        <TextArea label="Mensaje" rows={6} maxLength={5000} {...form.field("body")} error={save.fields.body ?? (body ? undefined : "Escribe el mensaje.")} />
        <Callout>Se corrige en la app de quienes ya lo recibieron. No les vuelve a sonar el teléfono.</Callout>
        <Problem of={save.problem} />
      </Stack>
    </Dialog>
  );
}
