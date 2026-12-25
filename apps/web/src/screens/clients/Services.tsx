"use client";

import { useState } from "react";
import { Archive, ClipboardCheck, MapPin, MapPinPlus, Plus } from "lucide-react";
import type { ServiceLabel, ServiceRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { listText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { navigate, useQuery } from "@/lib/router";
import { can, isAdmin, useMe } from "@/lib/session";
import { ClientFilter } from "@/parts/filters";
import {
  Button,
  Callout,
  ComplianceMeter,
  DataTable,
  Empty,
  Filters,
  Loaded,
  Page,
  PageHeader,
  Pill,
  Refreshing,
  SelectField,
  Soft,
  Stack
} from "@/ui";
import { LabelsDialog } from "./LabelsDialog";
import { Named, OrdersPill } from "./pieces";
import { ServiceForm } from "./ServiceForm";
import { worstFirst } from "./words";

const NO_FILTERS = { clientId: "", consignas: "", status: "ACTIVE" };

export default function Services() {
  const me = useMe();
  const manage = can(me, "CLIENTS_MANAGE");
  const [query, setQuery] = useQuery({ search: "", ...NO_FILTERS });
  const { search, clientId, consignas, status } = query;
  const [open, setOpen] = useState<"new" | "labels" | null>(null);
  const services = useApi<ServiceRow[]>("/services", { search, clientId, status }, { keep: true });
  const labels = useApi<ServiceLabel[]>(manage ? "/services/labels" : null);
  const roomy = useMedia("(min-width: 768px)");
  const loose = labels.data ?? [];

  const filters = [clientId, consignas, status === NO_FILTERS.status ? "" : status].filter(Boolean).length;
  const clear = () => setQuery({ search: "", ...NO_FILTERS });
  const matching = (rows: ServiceRow[]) => worstFirst(rows.filter((service) => !consignas || service.siteOrders === consignas));
  const add = manage ? (
    <Button variant="primary" icon={Plus} onClick={() => setOpen("new")}>
      Servicio nuevo
    </Button>
  ) : null;

  const nothing = () => {
    if (search) {
      return (
        <Empty icon={MapPin} title={`Ningún servicio coincide con "${search}"`} action={<Button onClick={clear}>Ver todos los servicios</Button>}>
          Busca por el nombre del servicio, su cliente o su ciudad.
        </Empty>
      );
    }
    if (filters > 0) {
      const good = consignas === "MISSING" && status === NO_FILTERS.status;
      return (
        <Empty
          icon={good ? ClipboardCheck : MapPin}
          title={good ? "Todos tienen sus consignas escritas" : "Ningún servicio con esos filtros"}
          action={<Button onClick={clear}>Ver todos los servicios</Button>}
        />
      );
    }
    return isAdmin(me) || manage ? (
      <Empty icon={MapPin} title="Todavía no hay servicios" action={add}>
        Un servicio es el lugar donde trabaja tu gente. Aquí vas a ver quién está listo en cada uno y a quién le falta algo.
      </Empty>
    ) : (
      <Empty icon={MapPin} title="Todavía no llevas ningún servicio">
        Cuando administración te ponga como responsable de uno, aquí vas a ver a su gente y cómo va.
      </Empty>
    );
  };

  return (
    <Page width="wide">
      <PageHeader
        title="Servicios"
        lead="¿Quién está listo en cada lugar? Primero salen los que necesitan atención."
        actions={services.data?.length === 0 && !search && filters === 0 ? null : add}
      />
      {loose.length > 0 ? (
        <Callout
          tone="warn"
          icon={MapPinPlus}
          title={
            loose.length === 1
              ? "Hay un servicio escrito a mano que falta registrar"
              : `Hay ${loose.length} servicios escritos a mano que falta registrar`
          }
          action={<Button onClick={() => setOpen("labels")}>Registrarlos</Button>}
        >
          {`${plural(
            loose.reduce((sum, label) => sum + label.people, 0),
            "persona dice",
            "personas dicen"
          )} trabajar ahí. Hasta que se registren no se les piden los cursos del lugar.`}
        </Callout>
      ) : null}
      <Filters
        search={{
          value: search,
          onChange: (next) => setQuery({ search: next }),
          label: "Buscar servicio",
          placeholder: roomy ? "Servicio, cliente o ciudad" : "Buscar servicio"
        }}
        active={filters}
        onClear={() => setQuery(NO_FILTERS)}
      >
        <ClientFilter value={clientId} onChange={(next) => setQuery({ clientId: next })} />
        <SelectField
          hideLabel
          label="Consignas"
          empty="Consignas: todas"
          value={consignas}
          onChange={(next) => setQuery({ consignas: next })}
          options={[
            { value: "MISSING", label: "Sin consignas" },
            { value: "DRAFT", label: "Consignas en borrador" },
            { value: "PUBLISHED", label: "Consignas al día" }
          ]}
        />
        <SelectField
          hideLabel
          label="Estado"
          value={status}
          onChange={(next) => setQuery({ status: next })}
          options={[
            { value: "ACTIVE", label: "Servicios activos" },
            { value: "ARCHIVED", label: "Archivados" }
          ]}
        />
      </Filters>
      <Loaded of={services} empty={(rows) => matching(rows).length === 0 && nothing()}>
        {(rows) => (
          <Refreshing on={services.refreshing}>
            <ServiceTable rows={matching(rows)} sameOrders={consignas !== ""} />
          </Refreshing>
        )}
      </Loaded>
      {open === "new" ? <ServiceForm onClose={() => setOpen(null)} onSaved={(service) => void navigate(`/gestion/servicios/${service.id}`)} /> : null}
      {open === "labels" ? <LabelsDialog labels={loose} onClose={() => setOpen(null)} /> : null}
    </Page>
  );
}

/** "5 servicios: 3 necesitan atención y 1 sin consignas." Con el filtro de consignas puesto, eso ya no se repite. */
function summary(rows: ServiceRow[], sameOrders: boolean): string {
  const count = (test: (service: ServiceRow) => boolean) => rows.filter(test).length;
  const attention = count(({ compliance }) => compliance.light === "RED" || compliance.light === "YELLOW");
  const missing = count((service) => service.siteOrders === "MISSING");
  const draft = count((service) => service.siteOrders === "DRAFT");
  const parts = [
    attention > 0 ? plural(attention, "necesita atención", "necesitan atención") : "",
    missing > 0 && !sameOrders ? `${missing} sin consignas` : "",
    draft > 0 && !sameOrders ? `${draft} con consignas en borrador` : ""
  ].filter(Boolean);
  return `${plural(rows.length, "servicio", "servicios")}${parts.length > 0 ? `: ${listText(parts)}` : ""}.`;
}

function ServiceTable({ rows, sameOrders }: { rows: ServiceRow[]; sameOrders: boolean }) {
  return (
    <Stack gap={3}>
      <p role="status">
        <Soft>{summary(rows, sameOrders)}</Soft>
      </p>
      <DataTable
        label="Servicios"
        rows={rows}
        rowKey={(service) => service.id}
        href={(service) => `/gestion/servicios/${service.id}`}
        columns={[
          {
            key: "name",
            title: "Servicio",
            main: true,
            cell: (service) => (
              <Named
                detail={[service.client?.name, service.city].filter(Boolean).join(" · ")}
                end={service.status === "ARCHIVED" ? <Pill icon={Archive}>Archivado</Pill> : null}
              >
                {service.name}
              </Named>
            )
          },
          { key: "compliance", title: "Cumplimiento", full: true, cell: (service) => <ComplianceMeter of={service.compliance} compact /> },
          {
            key: "ready",
            title: "Personas listas",
            cell: (service) => (service.people > 0 ? `${service.ready} de ${service.people}` : "Sin personas")
          },
          { key: "orders", title: "Consignas", cell: (service) => <OrdersPill of={service.siteOrders} /> },
          {
            key: "managers",
            title: "Responsables",
            full: true,
            cell: (service) => listText(service.managers.map((manager) => manager.name), 2) || <Soft>Sin responsable</Soft>
          }
        ]}
      />
    </Stack>
  );
}
