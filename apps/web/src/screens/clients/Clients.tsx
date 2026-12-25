"use client";

import { useState } from "react";
import { Archive, Building2, Plus } from "lucide-react";
import type { ClientRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateBrief } from "@/lib/format";
import { navigate, useQuery } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { Button, ComplianceMeter, DataTable, Empty, Filters, Loaded, Page, PageHeader, Pill, Refreshing, SelectField } from "@/ui";
import { ClientForm } from "./ClientForm";
import { Named } from "./pieces";
import { worstFirst } from "./words";

const NO_FILTERS = { search: "", status: "ACTIVE" };

export default function Clients() {
  const manage = can(useMe(), "CLIENTS_MANAGE");
  const [query, setQuery] = useQuery(NO_FILTERS);
  const [adding, setAdding] = useState(false);
  const clients = useApi<ClientRow[]>("/clients", query, { keep: true });
  const filtered = query.search !== "" || query.status !== NO_FILTERS.status;
  const start = manage ? (
    <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
      Cliente nuevo
    </Button>
  ) : null;

  return (
    <Page width="wide">
      <PageHeader
        title="Clientes"
        lead="Qué tan capacitada está la gente que trabaja con cada uno. Primero salen los que necesitan atención."
        actions={clients.data?.length === 0 && !filtered ? null : start}
      />
      <Filters
        search={{ value: query.search, onChange: (search) => setQuery({ search }), label: "Buscar cliente", placeholder: "Nombre o contacto" }}
        active={query.status === NO_FILTERS.status ? 0 : 1}
        onClear={() => setQuery({ status: NO_FILTERS.status })}
      >
        <SelectField
          hideLabel
          label="Estado"
          value={query.status}
          onChange={(status) => setQuery({ status })}
          options={[
            { value: "ACTIVE", label: "Clientes activos" },
            { value: "ARCHIVED", label: "Archivados" }
          ]}
        />
      </Filters>
      <Loaded
        of={clients}
        empty={(rows) =>
          rows.length > 0 ? false : filtered ? (
            <Empty
              icon={Building2}
              title={query.search ? "Ningún cliente con ese nombre" : "No hay clientes archivados"}
              action={<Button onClick={() => setQuery(NO_FILTERS)}>Ver todos los activos</Button>}
            />
          ) : (
            <Empty icon={Building2} title="Todavía no hay clientes" action={start}>
              Aquí vas a ver cómo va la gente de cada uno y cuándo se le mandó su último reporte.
            </Empty>
          )
        }
      >
        {(rows) => (
          <Refreshing on={clients.refreshing}>
            <DataTable
              label="Clientes"
              rows={worstFirst(rows)}
              rowKey={(client) => client.id}
              href={(client) => `/gestion/clientes/${client.id}`}
              columns={[
                {
                  key: "name",
                  title: "Cliente",
                  main: true,
                  cell: (client) => (
                    <Named detail={client.contactName} end={client.status === "ARCHIVED" ? <Pill icon={Archive}>Archivado</Pill> : null}>
                      {client.name}
                    </Named>
                  )
                },
                { key: "compliance", title: "Cumplimiento", full: true, cell: (client) => <ComplianceMeter of={client.compliance} compact /> },
                { key: "services", title: "Servicios", right: true, cell: (client) => client.services },
                { key: "people", title: "Colaboradores", right: true, cell: (client) => client.people },
                {
                  key: "report",
                  title: "Último reporte",
                  right: true,
                  cell: (client) => (client.lastReportAt ? `Mandado el ${dateBrief(client.lastReportAt)}` : "Ninguno mandado")
                }
              ]}
            />
          </Refreshing>
        )}
      </Loaded>
      {adding ? <ClientForm onClose={() => setAdding(false)} onSaved={(client) => void navigate(`/gestion/clientes/${client.id}`)} /> : null}
    </Page>
  );
}
