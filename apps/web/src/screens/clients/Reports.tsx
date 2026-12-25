"use client";

import { FilePlus2, FileText } from "lucide-react";
import type { ClientReportRow, Page as PageOf } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateBrief, percentText } from "@/lib/format";
import { useQuery } from "@/lib/router";
import { ClientFilter, ServiceFilter } from "@/parts/filters";
import { Button, DataTable, Empty, Filters, LightPill, Loaded, Page, PageHeader, Pager, Refreshing, Row, Soft, Stack, Strong } from "@/ui";
import { Named, SentPill } from "./pieces";
import { NEW_REPORT } from "./report-draft";
import { periodLabel, viaWords } from "./words";

const NO_FILTERS = { clientId: "", serviceId: "" };

export default function Reports() {
  const [query, setQuery] = useQuery({ ...NO_FILTERS, page: "1" });
  const reports = useApi<PageOf<ClientReportRow>>("/client-reports", query, { keep: true });
  const filters = [query.clientId, query.serviceId].filter(Boolean).length;
  const start = (
    <Button variant="primary" icon={FilePlus2} href={NEW_REPORT}>
      Preparar reporte
    </Button>
  );
  return (
    <Page width="wide">
      <PageHeader
        title="Reportes a clientes"
        lead="Los que ya se hicieron, de qué fechas son y si ya se mandaron."
        actions={reports.data?.total === 0 && filters === 0 ? null : start}
      />
      <Filters active={filters} onClear={() => setQuery(NO_FILTERS)}>
        <ClientFilter value={query.clientId} onChange={(clientId) => setQuery({ clientId, serviceId: "" })} />
        <ServiceFilter value={query.serviceId} onChange={(serviceId) => setQuery({ serviceId })} clientId={query.clientId} />
      </Filters>
      <Loaded
        of={reports}
        empty={({ total }) =>
          total > 0 ? false : filters > 0 ? (
            <Empty
              icon={FileText}
              title="Todavía no hay reportes de lo que escogiste"
              action={<Button onClick={() => setQuery(NO_FILTERS)}>Ver todos los reportes</Button>}
            />
          ) : (
            <Empty icon={FileText} title="Todavía no hay reportes" action={start}>
              Con un reporte le demuestras al cliente que la gente que lo cuida está capacitada. Aquí se van a guardar todos.
            </Empty>
          )
        }
      >
        {(page) => (
          <Refreshing on={reports.refreshing}>
            <Stack gap={4}>
              <DataTable
                label="Reportes a clientes"
                rows={page.items}
                rowKey={(report) => report.id}
                href={(report) => `/gestion/reportes/clientes/${report.id}`}
                columns={[
                  {
                    key: "title",
                    title: "Reporte",
                    main: true,
                    cell: (report) => <Named detail={[report.clientName, report.serviceName].filter(Boolean).join(" · ")}>{report.title}</Named>
                  },
                  { key: "period", title: "Periodo", full: true, cell: (report) => periodLabel(report.from, report.to) },
                  {
                    key: "percent",
                    title: "Cumplimiento",
                    cell: (report) =>
                      report.percent === null ? (
                        <Soft>No lo lleva</Soft>
                      ) : (
                        <Row gap={2}>
                          <Strong>{percentText(report.percent)}</Strong>
                          <LightPill of={report.light} />
                        </Row>
                      )
                  },
                  {
                    key: "made",
                    title: "Se hizo",
                    cell: (report) => <Named detail={report.createdByName}>{dateBrief(report.createdAt)}</Named>
                  },
                  {
                    key: "sent",
                    title: "¿Se mandó?",
                    cell: (report) => (
                      <>
                        <SentPill of={report} />
                        {report.sentAt ? (
                          <div>
                            <Soft small>{`El ${dateBrief(report.sentAt)}${report.sentVia ? `, ${viaWords(report.sentVia)}` : ""}`}</Soft>
                          </div>
                        ) : null}
                      </>
                    )
                  }
                ]}
              />
              <Pager of={page} onPage={(next) => setQuery({ page: String(next) })} noun={["reporte", "reportes"]} />
            </Stack>
          </Refreshing>
        )}
      </Loaded>
    </Page>
  );
}
