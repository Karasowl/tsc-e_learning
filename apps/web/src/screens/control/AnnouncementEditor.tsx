"use client";

/** Escribir un anuncio en dos pasos: escribirlo y, antes de publicar, ver cómo queda y a cuánta gente le llega. */
import { useState } from "react";
import { Trash2, Users } from "lucide-react";
import { api } from "@/lib/api";
import type { AnnouncementInput, AnnouncementReach, AnnouncementRow, AnnouncementScope, CourseRef, OrgSettings, ServiceRef } from "@/lib/contract";
import { useAction, useApi } from "@/lib/data";
import { useForm } from "@/lib/form";
import { isAdmin, useMe } from "@/lib/session";
import { withLinks } from "@/parts/links";
import { Button, Callout, Card, Choice, CoursePicker, Dialog, Menu, Problem, ServicePicker, Soft, Stack, TextArea, TextField, toast } from "@/ui";
import { peopleText, refreshAnnouncements, SCOPE } from "./announcement-words";
import styles from "./announcements.module.css";
import { hourText, isQuiet } from "./quiet";

type Draft = { scope: AnnouncementScope | null; course: CourseRef[]; service: ServiceRef[]; title: string; body: string };
type Target = Pick<AnnouncementInput, "scope" | "courseId" | "serviceId">;

/** Un borrador trae a quién va por su nombre: con eso basta para enseñarlo ya escogido. */
const draftOf = (row: AnnouncementRow | null): Draft => ({
  scope: row?.scope ?? null,
  course: row?.courseId ? [{ id: row.courseId, title: row.scopeLabel, kind: "COURSE" }] : [],
  service: row?.serviceId ? [{ id: row.serviceId, name: row.scopeLabel, clientId: null, clientName: null }] : [],
  title: row?.title ?? "",
  body: row?.body ?? ""
});

/** Null mientras falte escoger el curso o el servicio. */
function targetOf({ scope, course: [course], service: [service] }: Draft): Target | null {
  if (scope === "COURSE") {
    return course ? { scope, courseId: course.id } : null;
  }
  if (scope === "SERVICE") {
    return service ? { scope, serviceId: service.id } : null;
  }
  return scope && { scope };
}

export function AnnouncementEditor({
  row,
  onClose,
  onRemove
}: {
  /** El borrador que se sigue escribiendo. Null: uno nuevo. */
  row: AnnouncementRow | null;
  onClose: () => void;
  onRemove: () => void;
}) {
  const me = useMe();
  const form = useForm(draftOf(row));
  const { scope, course, service, title, body } = form.values;
  const [reviewing, setReviewing] = useState(false);
  /** Ya quiso seguir: se marca lo que falta. */
  const [tried, setTried] = useState(false);

  const target = targetOf(form.values);
  const reach = useApi<AnnouncementReach>(target ? "/announcements/reach" : null, target ?? {});
  const send = useAction(
    (to: Target, publish: boolean) => {
      const input: AnnouncementInput = { ...to, title: title.trim(), body: body.trim(), publish };
      return row ? api.put<AnnouncementRow>(`/announcements/${row.id}`, input) : api.post<AnnouncementRow>("/announcements", input);
    },
    {
      inline: true,
      onDone: ({ published, reached }) => {
        toast.ok(!published ? "Borrador guardado." : reached > 0 ? `Ya le llegó a ${peopleText(reached)}.` : "Publicado. Todavía no hay nadie a quien le llegue.");
        refreshAnnouncements();
        onClose();
      }
    }
  );
  /** A quién va, si ya no falta nada. */
  const ready = title.trim() && body.trim() ? target : null;
  const missing = (empty: boolean, text: string) => (tried && empty ? text : undefined);
  const saveDraft = () => {
    setTried(true);
    if (ready) {
      void send.run(ready, false);
    }
  };
  if (reviewing && ready) {
    return (
      <Dialog
        open
        title="Revisa antes de publicar"
        lead="Así lo va a ver la gente."
        dirty={form.dirty}
        onClose={onClose}
        onSubmit={() => void send.run(ready, true)}
        footer={
          <>
            <Button disabled={send.busy} onClick={() => setReviewing(false)}>
              Seguir escribiendo
            </Button>
            <Button variant="primary" type="submit" busy={send.busy}>
              Publicar anuncio
            </Button>
          </>
        }
      >
        <Stack gap={4}>
          <Card tone="sunken">
            <article className={styles.sheet}>
              <h3>{title.trim()}</h3>
              <Soft small>{[ready.scope === "COURSE" ? course[0]?.title : ready.scope === "SERVICE" ? service[0]?.name : "Todos", me.name].join(" · ")}</Soft>
              <p className={styles.text}>{withLinks(body.trim())}</p>
            </article>
          </Card>
          <Reach of={reach} />
          <Problem of={send.problem} />
        </Stack>
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      title={row ? "Seguir escribiendo" : "Escribir anuncio"}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => {
        setTried(true);
        send.clear();
        setReviewing(ready !== null);
      }}
      footer={
        <>
          {row ? (
            <span className={styles.more}>
              <Menu boxed label="Más acciones" items={[{ label: "Borrar borrador", icon: Trash2, danger: true, onSelect: onRemove }]} />
            </span>
          ) : null}
          <Button busy={send.busy} onClick={saveDraft}>
            Guardar borrador
          </Button>
          <Button variant="primary" type="submit" disabled={send.busy}>
            Revisar
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        <Choice<AnnouncementScope>
          label="¿Para quién es?"
          value={scope}
          onChange={(next) => form.set({ scope: next })}
          options={(isAdmin(me) ? (["GLOBAL", "COURSE", "SERVICE"] as const) : (["COURSE", "SERVICE"] as const)).map((value) => ({ value, ...SCOPE[value] }))}
          error={missing(!scope, "Escoge para quién es.")}
        />
        {scope === "COURSE" ? <CoursePicker single label="Curso" {...form.field("course")} error={missing(!course[0], "Escoge el curso.") ?? send.fields.courseId} /> : null}
        {scope === "SERVICE" ? (
          <ServicePicker single label="Servicio" {...form.field("service")} error={missing(!service[0], "Escoge el servicio.") ?? send.fields.serviceId} />
        ) : null}
        <TextField label="Título" placeholder="Cambió el acceso de proveedores" {...form.field("title")} error={missing(!title.trim(), "Escribe el título.") ?? send.fields.title} />
        <TextArea
          label="Mensaje"
          hint="Si pegas un enlace, la gente lo puede tocar."
          rows={6}
          maxLength={5000}
          {...form.field("body")}
          error={missing(!body.trim(), "Escribe el mensaje.") ?? send.fields.body}
        />
        <Problem of={send.problem} />
      </Stack>
    </Dialog>
  );
}

/** A cuánta gente le va a llegar y qué pasa después. */
function Reach({ of: { data, problem, reload } }: { of: ReturnType<typeof useApi<AnnouncementReach>> }) {
  const settings = useApi<OrgSettings>("/settings");
  if (problem && !data) {
    return (
      <Problem
        of={problem}
        action={
          <Button size="sm" onClick={() => void reload()}>
            Contar otra vez
          </Button>
        }
      />
    );
  }
  const quiet = settings.data?.quietHours;
  const nobody = data?.people === 0;
  return (
    <>
      <Callout icon={Users} tone={nobody ? "warn" : "info"} title={!data ? "Contando a la gente…" : nobody ? "Por ahora no le llega a nadie" : `Le va a llegar a ${peopleText(data.people)}`}>
        {nobody
          ? "Ahí no hay nadie con cuenta activa. Puedes guardarlo como borrador y publicarlo después."
          : quiet && isQuiet(quiet)
            ? `Lo ven al abrir la app. Ahorita es hora de descanso, así que el teléfono les suena a ${quiet.to % 12 === 1 ? "la" : "las"} ${hourText(quiet.to)}`
            : "A su bandeja y a su teléfono."}
      </Callout>
      {nobody ? null : <Soft small>Ya publicado puedes corregir el texto, pero no a quién le llegó.</Soft>}
    </>
  );
}
