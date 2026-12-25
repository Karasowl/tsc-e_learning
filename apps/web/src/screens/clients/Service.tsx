"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, BookOpen, FileText, IdCard, LifeBuoy, Pencil, UserPlus, UserRoundCog, Users } from "lucide-react";
import { api } from "@/lib/api";
import type { Ok, PersonOption, ServiceDetail } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { plural } from "@/lib/format";
import { Link, useParams, useQuery, useTitle } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { refreshAssignments } from "@/parts/assignments";
import { Button, Callout, Card, ComplianceMeter, confirmAction, Loaded, Menu, Page, PageHeader, Pill, SITE_ORDERS, Split, Tabs } from "@/ui";
import { AddPeople } from "./AddPeople";
import { ServiceCourses } from "./ServiceCourses";
import { ServiceCoverage } from "./ServiceCoverage";
import { ManagersDialog } from "./ServiceDialogs";
import { ServiceFacts } from "./ServiceFacts";
import { ServiceForm } from "./ServiceForm";
import { ServicePeople } from "./ServicePeople";
import { useBeside } from "./pieces";
import styles from "./clients.module.css";

const BACK = { href: "/gestion/servicios", label: "Servicios" };

export default function Service() {
  const { id } = useParams<"id">();
  const service = useApi<ServiceDetail>(`/services/${id}`);
  useTitle(service.data?.name);
  return (
    <Page width="wide">
      {service.data ? null : <PageHeader title="Servicio" back={BACK} />}
      <Loaded of={service}>
        {(data) => (
          <ServiceView
            key={data.id}
            service={data}
            onSaved={(saved) => {
              service.set(saved);
              refreshAssignments();
              refresh("/clients");
            }}
          />
        )}
      </Loaded>
    </Page>
  );
}

function ServiceView({ service, onSaved }: { service: ServiceDetail; onSaved: (service: ServiceDetail) => void }) {
  const me = useMe();
  const manage = can(me, "CLIENTS_MANAGE");
  const beside = useBeside();
  const [query, setQuery] = useQuery({ vista: "personas" });
  const [open, setOpen] = useState<"data" | "managers" | "people" | null>(null);
  const [cover, setCover] = useState<PersonOption>();
  const actions = useServiceActions(service);

  const archived = service.status === "ARCHIVED";
  const editable = service.canManage && !archived;
  const add = (person?: PersonOption) => {
    setCover(person);
    setOpen("people");
  };
  const edit = (what: "data" | "managers") => (manage ? () => setOpen(what) : null);
  const facts = <ServiceFacts service={service} onManagers={edit("managers")} onEdit={edit("data")} />;

  const tabs = (
    <Tabs
      label="Apartados del servicio"
      value={query.vista}
      onChange={(vista) => setQuery({ vista })}
      items={[
        { key: "personas", label: "Personas", icon: Users, count: service.people },
        { key: "cursos", label: "Cursos", icon: BookOpen, count: service.courses.length },
        ...(archived ? [] : [{ key: "cubrir" as const, label: "Quién puede cubrir", icon: LifeBuoy }]),
        ...(beside ? [] : [{ key: "datos" as const, label: "Datos", icon: IdCard }])
      ]}
    >
      {query.vista === "cursos" ? (
        <ServiceCourses service={service} editable={editable} onSaved={onSaved} />
      ) : query.vista === "cubrir" && !archived ? (
        <ServiceCoverage service={service} onAdd={editable ? add : null} />
      ) : query.vista === "datos" && !beside ? (
        facts
      ) : (
        <ServicePeople service={service} editable={editable} onAdd={editable ? () => add() : null} onSaved={onSaved} />
      )}
    </Tabs>
  );
  return (
    <>
      <PageHeader
        title={service.name}
        back={BACK}
        badge={archived ? <Pill icon={Archive}>Archivado</Pill> : null}
        lead={<Whose service={service} linked={can(me, "CLIENTS_MANAGE", "CLIENT_REPORTS")} />}
        actions={
          <>
            {editable && service.people > 0 ? (
              <Button variant="primary" icon={UserPlus} onClick={() => add()}>
                Agregar personas
              </Button>
            ) : null}
            <Menu
              label="Más acciones"
              boxed
              items={[
                can(me, "CLIENT_REPORTS") &&
                  !archived && {
                    label: "Preparar reporte para el cliente",
                    icon: FileText,
                    href: `/gestion/reportes/clientes/nuevo?${service.client ? `clientId=${service.client.id}&` : ""}serviceId=${service.id}`
                  },
                manage && { label: "Editar datos", icon: Pencil, onSelect: () => setOpen("data") },
                manage && { label: "Cambiar responsables", icon: UserRoundCog, onSelect: () => setOpen("managers") },
                manage && "line",
                manage &&
                  (archived
                    ? { label: "Activar servicio", icon: ArchiveRestore, onSelect: actions.activate }
                    : { label: "Archivar servicio", icon: Archive, danger: true, onSelect: () => void actions.archive() })
              ]}
            />
          </>
        }
      />
      {archived ? (
        <Callout
          icon={Archive}
          title="Este servicio está archivado"
          action={
            manage ? (
              <Button icon={ArchiveRestore} busy={actions.busy} onClick={actions.activate}>
                Activar servicio
              </Button>
            ) : null
          }
        >
          A su gente no se le piden sus cursos. Al activarlo se les vuelven a pedir, y lo que ya acreditaron se conserva.
        </Callout>
      ) : (
        <Ready service={service} />
      )}
      {beside ? (
        <Split side={facts} width={320}>
          <div className={styles.column}>{tabs}</div>
        </Split>
      ) : (
        tabs
      )}
      {open === "data" ? (
        <ServiceForm
          service={service}
          onClose={() => setOpen(null)}
          onSaved={(saved) => {
            onSaved(saved);
            setOpen(null);
          }}
        />
      ) : null}
      {open === "managers" ? <ManagersDialog service={service} onClose={() => setOpen(null)} onSaved={onSaved} /> : null}
      {open === "people" ? <AddPeople service={service} person={cover} onClose={() => setOpen(null)} onSaved={onSaved} /> : null}
    </>
  );
}

function Whose({ service, linked }: { service: ServiceDetail; linked: boolean }) {
  const { client, city, serviceLine } = service;
  const rest = [client ? null : "Sin cliente", city, serviceLine].filter(Boolean).join(" · ");
  return (
    <>
      {client ? linked ? <Link href={`/gestion/clientes/${client.id}`} className={styles.textLink}>{client.name}</Link> : client.name : null}
      {client && rest ? " · " : null}
      {rest}
    </>
  );
}

/** La pregunta de esta pantalla: cuántos están listos para trabajar aquí, y qué falta para que lo estén todos. */
function Ready({ service }: { service: ServiceDetail }) {
  const me = useMe();
  const { people, ready, siteOrders, compliance } = service;
  const draft = service.courses.find(({ course }) => course.kind === "SITE_ORDERS" && course.status !== "PUBLISHED");
  const looks = SITE_ORDERS[siteOrders];
  return (
    <>
      {people > 0 ? (
        <Card>
          <div className={styles.ready}>
            <p className={styles.readyText}>
              <strong>
                {ready} de {people}
              </strong>
              <span>{`${ready === 1 ? "listo" : "listos"} para trabajar aquí. ${
                ready === people ? "No falta nadie." : `A ${plural(people - ready, "persona le falta", "personas les falta")} algo.`
              }`}</span>
            </p>
            <ComplianceMeter of={compliance} label="Cumplimiento" thick />
          </div>
        </Card>
      ) : null}
      {siteOrders === "MISSING" ? (
        <Callout
          tone="warn"
          icon={looks.icon}
          title="Faltan las consignas de este servicio"
          action={
            can(me, "COURSES_CREATE") ? (
              <Button href={`/gestion/cursos/nuevo?kind=SITE_ORDERS&serviceId=${service.id}`}>Escribir consignas</Button>
            ) : null
          }
        >
          Son las instrucciones propias de este lugar. Su gente las lee y presenta un examen para demostrar que las sabe.
        </Callout>
      ) : siteOrders === "DRAFT" ? (
        <Callout
          tone="warn"
          icon={looks.icon}
          title="Las consignas todavía no se publican"
          action={draft ? <Button href={`/gestion/cursos/${draft.course.id}`}>Abrir consignas</Button> : null}
        >
          Mientras sigan en borrador, nadie las ve ni se le piden a la gente de este lugar.
        </Callout>
      ) : null}
    </>
  );
}

function useServiceActions({ id, name, people }: ServiceDetail) {
  const onDone = () => {
    refreshAssignments();
    refresh("/clients");
  };
  const archive = useAction(() => api.put<Ok>(`/services/${id}/status`, { status: "ARCHIVED" }), { ok: `${name} quedó archivado`, onDone });
  const activate = useAction(() => api.put<Ok>(`/services/${id}/status`, { status: "ACTIVE" }), { ok: `${name} está activo otra vez`, onDone });
  return {
    busy: activate.busy,
    activate: () => void activate.run(),
    archive: async () => {
      const effect =
        people === 0
          ? "Deja de salir en tus listas."
          : `A ${plural(people, "persona se le dejan", "personas se les dejan")} de pedir los cursos de este lugar. ` +
            "Lo pendiente queda en pausa y lo que ya se acreditó se conserva.";
      const body = `${effect} Se puede activar otra vez cuando quieras.`;
      if (await confirmAction({ title: `¿Archivar ${name}?`, body, confirm: "Archivar servicio", danger: true })) {
        void archive.run();
      }
    }
  };
}
