"use client";

/** Programar una capacitación en sitio. Con `?sesion=` cambia una que ya está. */
import { CalendarX } from "lucide-react";
import type { CourseOption, ServiceRef, ServiceRow, SessionDetail } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { sessionPath } from "@/lib/roll-call";
import { useQuery, useTitle } from "@/lib/router";
import { isAdmin, useMe } from "@/lib/session";
import { Button, Empty, Loaded, Page, PageHeader } from "@/ui";
import { SessionEditor } from "./SessionEditor";
import { blankDraft, draftOf } from "./session-draft";

const byName = (a: ServiceRef, b: ServiceRef) => a.name.localeCompare(b.name, "es");
const asRef = ({ id, name, client }: ServiceRow): ServiceRef => ({ id, name, clientId: client?.id ?? null, clientName: client?.name ?? null });

export default function SessionForm() {
  const [{ sesion }] = useQuery({ sesion: "" });
  const services = useApi<ServiceRow[]>("/services", { status: "ACTIVE" });
  useTitle(sesion ? "Cambiar capacitación" : "Programar capacitación");
  return (
    <Page>
      <PageHeader
        title={sesion ? "Cambiar capacitación" : "Programar capacitación"}
        back={sesion ? { href: `/gestion/sesiones/${sesion}`, label: "Capacitación" } : { href: "/gestion/sesiones", label: "Capacitación en sitio" }}
        {...(sesion ? {} : { lead: "A quien invites le llega un aviso con el día, la hora y el lugar." })}
      />
      <Loaded of={services}>
        {(rows) => {
          const refs = rows.map(asRef).sort(byName);
          return sesion ? <Change key={sesion} id={sesion} services={refs} /> : <Create services={refs} />;
        }}
      </Loaded>
    </Page>
  );
}

function Create({ services }: { services: ServiceRef[] }) {
  const me = useMe();
  // Lo que traiga la dirección solo es el punto de partida: se lee una vez.
  const [{ courseId, serviceId }] = useQuery({ courseId: "", serviceId: "" });
  const courses = useApi<CourseOption[]>(courseId ? "/admin/courses/options" : null, { published: 1, give: 1 });
  const only = !isAdmin(me) && services.length === 1 ? services[0]?.id : undefined;
  const place = services.find((service) => service.id === serviceId)?.id ?? only ?? "";
  return courseId ? (
    <Loaded of={courses}>
      {(options) => <SessionEditor start={blankDraft(me, options.find((course) => course.id === courseId) ?? null, place)} services={services} />}
    </Loaded>
  ) : (
    <SessionEditor start={blankDraft(me, null, place)} services={services} />
  );
}

function Change({ id, services }: { id: string; services: ServiceRef[] }) {
  const session = useApi<SessionDetail>(sessionPath(id));
  return (
    <Loaded
      of={session}
      empty={({ status }) =>
        status !== "SCHEDULED" && (
          <Empty
            icon={CalendarX}
            title={status === "DONE" ? "Esta capacitación ya se cerró" : "Esta capacitación se canceló"}
            action={
              <Button variant="primary" href={`/gestion/sesiones/${id}`}>
                Ver la capacitación
              </Button>
            }
          >
            {status === "DONE" ? "Ya no se le cambian los datos. Solo se puede corregir quién asistió." : "Ya no se puede cambiar. Si todavía hace falta, programa otra."}
          </Empty>
        )
      }
    >
      {(data) => {
        const own = data.service;
        const listed = !own || services.some((service) => service.id === own.id);
        return <SessionEditor start={draftOf(data)} session={data} services={listed ? services : [own, ...services]} />;
      }}
    </Loaded>
  );
}
