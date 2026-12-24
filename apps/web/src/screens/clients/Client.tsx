"use client";

import { useState, type ReactNode } from "react";
import { Archive, ArchiveRestore, FileText, MapPin, Pencil, Phone, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { ClientDetail, Ok } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { dateBrief, listText, percentText, plural } from "@/lib/format";
import { navigate, useParams, useTitle } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { ServiceItem } from "@/parts/rows";
import {
  Button,
  Callout,
  Card,
  confirmAction,
  Empty,
  LightPill,
  List,
  Loaded,
  Menu,
  Page,
  PageHeader,
  Pill,
  Section,
  Soft,
  Split,
  Stack,
  Stat,
  Stats,
  Strong
} from "@/ui";
import { ClientForm } from "./ClientForm";
import styles from "./clients.module.css";
import { ContactButtons, ReportItem, useBeside } from "./pieces";
import { ServiceForm } from "./ServiceForm";
import { phoneLinks, worstFirst } from "./words";

const BACK = { href: "/gestion/clientes", label: "Clientes" };
/** Los que trae el cliente. De ahí en adelante se ven en la pantalla de reportes. */
const REPORTS_SHOWN = 30;

export default function Client() {
  const { id } = useParams<"id">();
  const client = useApi<ClientDetail>(`/clients/${id}`);
  useTitle(client.data?.name);
  return (
    <Page>
      {client.data ? null : <PageHeader title="Cliente" back={BACK} />}
      <Loaded of={client}>{(data) => <ClientView client={data} onSaved={client.set} />}</Loaded>
    </Page>
  );
}

function ClientView({ client, onSaved }: { client: ClientDetail; onSaved: (client: ClientDetail) => void }) {
  const me = useMe();
  const manage = can(me, "CLIENTS_MANAGE");
  const prepares = can(me, "CLIENT_REPORTS");
  const beside = useBeside();
  const [open, setOpen] = useState<"data" | "service" | null>(null);
  const actions = useClientActions(client);

  const archived = client.status === "ARCHIVED";
  const active = worstFirst(client.serviceList.filter((service) => service.status === "ACTIVE"));
  const closed = client.serviceList.filter((service) => service.status === "ARCHIVED");
  const attention = active.filter((service) => service.compliance.light === "RED" || service.compliance.light === "YELLOW").length;
  const { compliance } = client;

  const contact = (
    <Section title="Contacto">
      <Card>
        <Contact client={client} onEdit={manage ? () => setOpen("data") : null} />
      </Card>
    </Section>
  );
  return (
    <>
      <PageHeader
        title={client.name}
        back={BACK}
        badge={archived ? <Pill icon={Archive}>Archivado</Pill> : compliance.light === "NONE" ? null : <LightPill of={compliance.light} />}
        actions={
          <>
            {prepares && active.length > 0 ? (
              <Button variant="primary" icon={FileText} href={`/gestion/reportes/clientes/nuevo?clientId=${client.id}`}>
                Preparar reporte
              </Button>
            ) : null}
            {manage ? (
              <Menu
                label="Más acciones"
                boxed
                items={[
                  { label: "Editar datos", icon: Pencil, onSelect: () => setOpen("data") },
                  !archived && { label: "Agregar servicio", icon: Plus, onSelect: () => setOpen("service") },
                  "line",
                  archived
                    ? { label: "Activar cliente", icon: ArchiveRestore, onSelect: actions.activate }
                    : { label: "Archivar cliente", icon: Archive, danger: true, onSelect: () => void actions.archive() },
                  client.serviceList.length === 0 &&
                    client.reports.length === 0 && { label: "Eliminar cliente", icon: Trash2, danger: true, onSelect: () => void actions.remove() }
                ]}
              />
            ) : null}
          </>
        }
      />
      {archived ? (
        <Callout
          icon={Archive}
          title="Este cliente está archivado"
          action={
            manage ? (
              <Button icon={ArchiveRestore} busy={actions.busy} onClick={actions.activate}>
                Activar cliente
              </Button>
            ) : null
          }
        >
          A la gente de sus servicios no se le piden sus cursos. Al activarlo regresan los servicios que se archivaron con él.
        </Callout>
      ) : null}
      <Stats>
        <Stat
          label="Cumplimiento"
          value={percentText(compliance.percent)}
          hint={
            compliance.assigned > 0
              ? `${compliance.accredited} de ${plural(compliance.assigned, "acreditación", "acreditaciones")}`
              : "Todavía no hay cursos que medir"
          }
        />
        <Stat label="Colaboradores" value={client.people} hint={`En ${plural(client.services, "servicio", "servicios")}`} />
        <Stat
          label="Servicios"
          value={client.services}
          hint={attention > 0 ? `${plural(attention, "necesita", "necesitan")} atención` : client.services > 0 ? "Ninguno con pendientes" : null}
        />
        <Stat
          label="Último reporte"
          value={client.lastReportAt ? dateBrief(client.lastReportAt) : "Ninguno"}
          hint={client.lastReportAt ? "Se le mandó ese día" : "No se le ha mandado"}
        />
      </Stats>
      {beside ? null : contact}
      <Beside on={beside} side={contact}>
        <Stack gap={6}>
          <Section
            title="Servicios"
            count={active.length}
            lead={active.length > 1 ? "Primero los que necesitan atención." : null}
            action={
              manage && !archived && active.length > 0 ? (
                <Button size="sm" icon={Plus} onClick={() => setOpen("service")}>
                  Agregar servicio
                </Button>
              ) : null
            }
          >
            {active.length > 0 ? (
              <Card flush>
                <List label="Servicios">
                  {active.map((service) => (
                    <ServiceItem key={service.id} service={service} hideClient />
                  ))}
                </List>
              </Card>
            ) : (
              <Empty
                icon={MapPin}
                title={archived ? "Sin servicios activos" : "Falta su primer servicio"}
                action={
                  manage && !archived ? (
                    <Button variant="primary" icon={Plus} onClick={() => setOpen("service")}>
                      Agregar servicio
                    </Button>
                  ) : null
                }
              >
                {archived ? null : "Es el lugar donde va a trabajar tu gente: una planta, una plaza, una caseta."}
              </Empty>
            )}
          </Section>
          {closed.length > 0 ? (
            <Section title="Servicios archivados" count={closed.length}>
              <Card flush>
                <List label="Servicios archivados">
                  {closed.map((service) => (
                    <ServiceItem key={service.id} service={service} hideClient />
                  ))}
                </List>
              </Card>
            </Section>
          ) : null}
          {prepares ? (
            <Section
              title="Reportes"
              action={
                client.reports.length >= REPORTS_SHOWN ? (
                  <Button size="sm" variant="quiet" href={`/gestion/reportes/clientes?clientId=${client.id}`}>
                    Ver todos
                  </Button>
                ) : null
              }
            >
              {client.reports.length > 0 ? (
                <Card flush>
                  <List label="Reportes">
                    {client.reports.map((report) => (
                      <ReportItem key={report.id} report={report} />
                    ))}
                  </List>
                </Card>
              ) : (
                <Empty icon={FileText} title="Todavía no se le hace ningún reporte">
                  Con un reporte el cliente ve qué tan capacitada está la gente que lo cuida.
                </Empty>
              )}
            </Section>
          ) : null}
        </Stack>
      </Beside>
      {open === "data" ? (
        <ClientForm
          client={client}
          onClose={() => setOpen(null)}
          onSaved={(saved) => {
            onSaved(saved);
            setOpen(null);
          }}
        />
      ) : null}
      {open === "service" ? (
        <ServiceForm clientId={client.id} onClose={() => setOpen(null)} onSaved={(service) => void navigate(`/gestion/servicios/${service.id}`)} />
      ) : null}
    </>
  );
}

/** Con espacio, el contacto va a un lado. Si no, ya salió arriba. */
const Beside = ({ on, side, children }: { on: boolean; side: ReactNode; children: ReactNode }) =>
  on ? (
    <Split side={side} sticky>
      {children}
    </Split>
  ) : (
    children
  );

function Contact({ client, onEdit }: { client: ClientDetail; onEdit: (() => void) | null }) {
  const { name, contactName, contactPhone, contactEmail, notes } = client;
  if (!contactName && !contactPhone && !contactEmail && !notes) {
    return (
      <Empty bare icon={Phone} title="Sin datos de contacto" action={onEdit ? <Button onClick={onEdit}>Agregar contacto</Button> : null}>
        Con su teléfono se le manda el reporte directo por WhatsApp.
      </Empty>
    );
  }
  const lines = [contactPhone ? phoneLinks(contactPhone).text : null, contactEmail].filter(Boolean);
  return (
    <Stack>
      <Stack gap={1}>
        <Strong>{contactName ?? name}</Strong>
        {lines.map((line) => (
          <Soft key={line}>{line}</Soft>
        ))}
      </Stack>
      {contactPhone || contactEmail ? <ContactButtons name={contactName ?? name} phone={contactPhone} email={contactEmail} /> : null}
      {notes ? (
        <Stack gap={1}>
          <Soft small>Notas</Soft>
          <p className={styles.notes}>{notes}</p>
        </Stack>
      ) : null}
    </Stack>
  );
}

function useClientActions({ id, name, serviceList }: ClientDetail) {
  const done = () => refresh("/clients", "/services");
  const archive = useAction(() => api.put<Ok>(`/clients/${id}/status`, { status: "ARCHIVED" }), { ok: `${name} quedó archivado`, onDone: done });
  const activate = useAction(() => api.put<Ok>(`/clients/${id}/status`, { status: "ACTIVE" }), { ok: `${name} está activo otra vez`, onDone: done });
  const remove = useAction(() => api.delete<Ok>(`/clients/${id}`), {
    ok: `Se eliminó a ${name}`,
    // Primero se sale: si no, esta pantalla volvería a pedir algo que ya no existe.
    onDone: () => void navigate("/gestion/clientes", { replace: true }).then(done)
  });
  const active = serviceList.filter((service) => service.status === "ACTIVE");
  return {
    busy: activate.busy,
    activate: () => void activate.run(),
    archive: async () => {
      const body =
        active.length === 0
          ? "Deja de salir en tus listas. Se puede activar otra vez cuando quieras."
          : `También se ${active.length === 1 ? "archiva su servicio" : `archivan sus ${active.length} servicios`}: ${listText(
              active.map((service) => service.name),
              6
            )}. A su gente se le dejan de pedir esos cursos y lo que ya acreditó se conserva. Se puede activar otra vez cuando quieras.`;
      if (await confirmAction({ title: `¿Archivar a ${name}?`, body, confirm: "Archivar cliente", danger: true })) {
        void archive.run();
      }
    },
    remove: async () => {
      const body = "No tiene servicios ni reportes, así que se borra por completo. No se puede deshacer.";
      if (await confirmAction({ title: `¿Eliminar a ${name}?`, body, confirm: "Eliminar cliente", danger: true })) {
        void remove.run();
      }
    }
  };
}
