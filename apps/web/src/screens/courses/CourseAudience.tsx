"use client";

/** Para quién es el curso y qué servicios lo piden. Con el curso publicado, cambiarlo asigna gente en ese momento. */
import { useState } from "react";
import { Building2, Plus, X } from "lucide-react";
import { api } from "@/lib/api";
import type { AssignReach, CourseEditor, ServiceRef } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { plural } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Button, Callout, Card, Choice, confirmAction, Dialog, Empty, IconButton, IconTile, List, ListItem, Problem, Section, ServicePicker, Stack, toast } from "@/ui";
import { changeCourses } from "../clients/CourseDialog";
import { PART } from "./CourseChecklist";
import { countsReach } from "./course-actions";
import { SLOW, type CourseEditing } from "./course-editing";
import { AUDIENCE } from "./course-words";

type Audience = CourseEditor["audience"];

/** Qué pasa en ese momento si el curso ya está publicado. */
async function consequence(course: CourseEditor, next: Audience, counts: boolean): Promise<string> {
  if (next === "EVERYONE") {
    const reach = counts ? await api.get<AssignReach>("/assignments/reach", { courseIds: course.id, everyone: true }).catch(() => null) : null;
    return reach?.receive === 0
      ? "Toda tu gente ya lo tiene. Le va a llegar también a quien entre después."
      : `Se le asigna en este momento a ${reach ? plural(reach.receive, "persona que no lo tiene", "personas que no lo tienen") : "todos los que no lo tienen"}, y a quien entre después.`;
  }
  return `A quien ya lo tiene no se le quita. ${next === "SERVICE" ? "Desde ahora le llega a la gente de los servicios que lo pidan." : "Desde ahora solo le llega a quien se le asigne."}`;
}

export function CourseAudience({ editing }: { editing: CourseEditing }) {
  const me = useMe();
  const { course, path, act, busy } = editing;
  const { audience, kind, status, title } = course;
  const asking = useAction(async (next: Audience) => {
    const sure =
      status !== "PUBLISHED" ||
      (await confirmAction({
        title: next === "EVERYONE" ? `¿Pedirle ${title} a toda la empresa?` : `¿Cambiar para quién es ${title}?`,
        body: await consequence(course, next, countsReach(me, next)),
        confirm: next === "EVERYONE" ? "Pedirlo a todos" : "Cambiar"
      }));
    const done = sure && (await act(() => api.put<CourseEditor>(path, { audience: next }, SLOW)));
    if (done) {
      toast.ok(status === "PUBLISHED" && done.people > 0 ? `Listo. Ya lo ${done.people === 1 ? "tiene 1 persona" : `tienen ${done.people} personas`}.` : "Guardado");
    }
  });
  return (
    <Section id={PART.audience} title="Para quién es" {...(kind === "SITE_ORDERS" ? { lead: "Las consignas son para la gente que trabaja en el servicio." } : {})}>
      <Stack gap={4}>
        {kind === "SITE_ORDERS" ? null : (
          <Choice
            label="Para quién es"
            hideLabel
            value={audience}
            disabled={busy || asking.busy}
            onChange={(next) => void asking.run(next)}
            options={[AUDIENCE.SELECTED, AUDIENCE.EVERYONE, AUDIENCE.SERVICE]}
          />
        )}
        {audience === "SERVICE" || course.services.length > 0 ? <Services editing={editing} /> : null}
      </Stack>
    </Section>
  );
}

function Services({ editing: { course, path, act, show, busy } }: { editing: CourseEditing }) {
  const me = useMe();
  const [adding, setAdding] = useState(false);
  const { services, title, status } = course;
  const manage = can(me, "CLIENTS_MANAGE", "ASSIGNMENTS_MANAGE");
  const link = async (service: ServiceRef, on: boolean) => {
    const { assigned } = await changeCourses(service.id, (courses) => [
      ...courses.filter((other) => other.courseId !== course.id),
      ...(on ? [{ courseId: course.id, dueDays: null, positions: [] }] : [])
    ]);
    return { assigned, course: await api.get<CourseEditor>(path) };
  };
  const remove = async (service: ServiceRef) => {
    const sure = await confirmAction({
      title: `¿Quitar ${title} de ${service.name}?`,
      body: status === "PUBLISHED" ? "Deja de pedirse ahí. A quien lo tenga pendiente por ese servicio se le pone en pausa, y quien ya lo acreditó conserva su constancia." : "Deja de pedirse ahí.",
      confirm: "Quitar servicio",
      danger: true
    });
    if (sure && (await act(async () => (await link(service, false)).course))) {
      toast.ok(`${service.name} ya no lo pide`);
    }
  };
  return (
    <Section
      level={3}
      title="Servicios que lo piden"
      action={
        manage ? (
          <Button size="sm" icon={Plus} onClick={() => setAdding(true)}>
            Agregar servicio
          </Button>
        ) : null
      }
    >
      {services.length > 0 ? (
        <Card flush>
          <List label="Servicios que lo piden">
            {services.map((service) => (
              <ListItem
                key={service.id}
                start={<IconTile icon={Building2} />}
                title={service.name}
                detail={service.clientName}
                end={manage ? <IconButton icon={X} label={`Quitar ${service.name}`} disabled={busy} onClick={() => void remove(service)} /> : null}
              />
            ))}
          </List>
        </Card>
      ) : (
        <Empty icon={Building2} title="Ningún servicio lo pide todavía">
          {manage ? "Agrega los servicios y le llega solo a la gente que trabaja ahí." : "Lo agrega quien administra los servicios."}
        </Empty>
      )}
      {adding ? (
        <AddService
          course={course}
          onClose={() => setAdding(false)}
          onLink={async (service) => {
            const saved = await link(service, true);
            show(saved.course);
            toast.ok(`${service.name} ya lo pide.${saved.assigned > 0 ? ` Se le asignó a ${plural(saved.assigned, "persona", "personas")}.` : ""}`);
          }}
        />
      ) : null}
    </Section>
  );
}

function AddService({ course, onLink, onClose }: { course: CourseEditor; onLink: (service: ServiceRef) => Promise<void>; onClose: () => void }) {
  const [service, setService] = useState<ServiceRef | null>(null);
  const [missing, setMissing] = useState(false);
  const save = useAction(onLink, { inline: true, onDone: onClose });
  return (
    <Dialog
      open
      title={`¿Qué servicio pide ${course.title}?`}
      onClose={onClose}
      dirty={service !== null}
      onSubmit={() => {
        setMissing(true);
        if (service) {
          void save.run(service);
        }
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            Agregar servicio
          </Button>
        </>
      }
    >
      <Stack gap={4}>
        <ServicePicker
          single
          label="Servicio"
          value={service ? [service] : []}
          onChange={([next]) => setService(next ?? null)}
          blocked={({ id }) => (course.services.some((item) => item.id === id) ? "Ya lo pide" : null)}
          error={missing && !service ? "Escoge un servicio." : undefined}
        />
        <Callout>
          {course.status === "PUBLISHED" ? "Se le asigna en este momento a quien trabaja ahí, y también a quien vaya entrando." : "Cuando publiques el curso le llega a quien trabaja ahí, y también a quien vaya entrando."} Para
          pedirlo solo a ciertos puestos, hazlo desde el servicio.
        </Callout>
        <Problem of={save.problem} />
      </Stack>
    </Dialog>
  );
}
