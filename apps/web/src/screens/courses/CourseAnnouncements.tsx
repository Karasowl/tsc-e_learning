"use client";

/** Anuncios para la gente que lleva el curso, con a cuántos les llegó y cuántos ya lo leyeron. */
import { useState } from "react";
import { Megaphone, PenLine, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { AnnouncementInput, AnnouncementRow, CourseEditor, Page } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { useForm } from "@/lib/form";
import { agoText, plural } from "@/lib/format";
import { Button, Callout, Card, confirmAction, Dialog, Empty, Loaded, Menu, Pager, Pill, Problem, Refreshing, Row, Soft, Stack, TextArea, TextField, toast } from "@/ui";
import styles from "./course-tabs.module.css";

const refreshAnnouncements = () => refresh("/announcements", "/me/announcements", "/me/notices");

export function CourseAnnouncements({ course }: { course: CourseEditor }) {
  const [page, setPage] = useState(1);
  /** El que se está escribiendo. "new" es uno nuevo. */
  const [writing, setWriting] = useState<AnnouncementRow | "new" | null>(null);
  const list = useApi<Page<AnnouncementRow>>("/announcements", { courseId: course.id, page }, { keep: true });
  const remove = useAction(async (row: AnnouncementRow) => {
    const sure = await confirmAction({
      title: `¿Borrar el anuncio ${row.title}?`,
      body: row.published ? "Desaparece también de la app de quienes ya lo recibieron." : "Es un borrador y nadie lo ha visto.",
      confirm: "Borrar anuncio",
      danger: true
    });
    if (sure) {
      await api.delete(`/announcements/${row.id}`);
      toast.ok("Anuncio borrado");
      refreshAnnouncements();
    }
  });
  const write = (
    <Button icon={Megaphone} onClick={() => setWriting("new")}>
      Escribir anuncio
    </Button>
  );
  return (
    <Stack gap={4}>
      <Loaded
        of={list}
        empty={({ total }) =>
          total === 0 && (
            <Empty icon={Megaphone} title="Todavía no hay anuncios" action={write}>
              Sirven para avisar de un cambio o de una fecha a toda la gente que lleva el curso.
            </Empty>
          )
        }
      >
        {(data) => (
          <Refreshing on={list.refreshing}>
            <Stack gap={4}>
              <Row between>
                <Soft>{plural(data.total, "anuncio", "anuncios")}</Soft>
                {write}
              </Row>
              <ul className={styles.announcements}>
                {data.items.map((row) => (
                  <li key={row.id}>
                    <Card>
                      <Announcement row={row} onEdit={() => setWriting(row)} onRemove={() => void remove.run(row)} busy={remove.busy} />
                    </Card>
                  </li>
                ))}
              </ul>
              {data.total > data.pageSize ? <Pager of={data} onPage={setPage} noun={["anuncio", "anuncios"]} /> : null}
            </Stack>
          </Refreshing>
        )}
      </Loaded>
      {writing ? <WriteDialog course={course} {...(writing === "new" ? {} : { row: writing })} onClose={() => setWriting(null)} /> : null}
    </Stack>
  );
}

function Announcement({ row, onEdit, onRemove, busy }: { row: AnnouncementRow; onEdit: () => void; onRemove: () => void; busy: boolean }) {
  const { title, body, date, authorName, published, reached, read, canEdit } = row;
  return (
    <Stack gap={2}>
      <div className={styles.announcement}>
        <div>
          <h2>{title}</h2>
          <Soft>{[authorName, agoText(date)].filter(Boolean).join(" · ")}</Soft>
        </div>
        {canEdit ? (
          <Menu
            label={`Acciones para ${title}`}
            items={[
              { label: published ? "Corregir el texto" : "Seguir escribiendo", icon: PenLine, onSelect: onEdit },
              { label: "Borrar anuncio", icon: Trash2, danger: true, disabled: busy, onSelect: onRemove }
            ]}
          />
        ) : null}
      </div>
      <p className={styles.body}>{body}</p>
      {published ? (
        <Soft>{reached === 0 ? "No le llegó a nadie" : `Le llegó a ${plural(reached, "persona", "personas")}. ${read === 0 ? "Nadie lo ha leído todavía" : read === reached ? "Ya lo leyeron todos" : `Lo ${read === 1 ? "leyó" : "leyeron"} ${read}`}`}.</Soft>
      ) : (
        <Row>
          <Pill>Borrador</Pill>
        </Row>
      )}
    </Stack>
  );
}

function WriteDialog({ course, row, onClose }: { course: CourseEditor; row?: AnnouncementRow; onClose: () => void }) {
  const form = useForm({ title: row?.title ?? "", body: row?.body ?? "" });
  const [missing, setMissing] = useState(false);
  const title = form.values.title.trim();
  const body = form.values.body.trim();
  const live = row?.published ?? false;
  const send = useAction(
    (publish: boolean) => {
      const input: AnnouncementInput = { title, body, scope: "COURSE", courseId: course.id, publish };
      return row ? api.put<AnnouncementRow>(`/announcements/${row.id}`, input) : api.post<AnnouncementRow>("/announcements", input);
    },
    {
      inline: true,
      onDone: ({ published, reached }) => {
        toast.ok(!published ? "Borrador guardado" : live ? "Anuncio corregido" : reached > 0 ? `Ya le llegó a ${plural(reached, "persona", "personas")}` : "Publicado");
        refreshAnnouncements();
        onClose();
      }
    }
  );
  const submit = (publish: boolean) => {
    setMissing(true);
    if (title && body) {
      void send.run(publish);
    }
  };
  return (
    <Dialog
      open
      title={live ? "Corregir anuncio" : row ? "Seguir escribiendo" : "Escribir anuncio"}
      onClose={onClose}
      dirty={form.dirty}
      onSubmit={() => submit(true)}
      footer={
        <>
          {live ? (
            <Button onClick={onClose}>Cancelar</Button>
          ) : (
            <Button disabled={send.busy} onClick={() => submit(false)}>
              Guardar borrador
            </Button>
          )}
          <Button variant="primary" type="submit" busy={send.busy}>
            {live ? "Guardar cambios" : "Publicar anuncio"}
          </Button>
        </>
      }
    >
      <Stack gap={4}>
        <TextField label="Título" placeholder="Cambió el acceso de proveedores" {...form.field("title")} error={send.fields.title ?? (missing && !title ? "Escribe el título." : undefined)} />
        <TextArea label="Mensaje" rows={6} maxLength={5000} {...form.field("body")} error={send.fields.body ?? (missing && !body ? "Escribe el mensaje." : undefined)} />
        <Callout>
          {live
            ? "Se corrige en la app de quienes ya lo recibieron. No les vuelve a sonar el teléfono."
            : course.people > 0
              ? `Lo ${course.people === 1 ? "lleva" : "llevan"} ${plural(course.people, "persona", "personas")}. Les llega a su teléfono y a su bandeja, y también a quien lo da.`
              : "Todavía no lo lleva nadie: solo le llegaría a quien lo da."}
        </Callout>
        <Problem of={send.problem} />
      </Stack>
    </Dialog>
  );
}
