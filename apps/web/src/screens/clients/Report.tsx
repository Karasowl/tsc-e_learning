"use client";

import { FilePlus2, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { ClientReportDetail, Ok } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { dateLong, listText } from "@/lib/format";
import { navigate, useParams, useTitle } from "@/lib/router";
import { isAdmin, useMe } from "@/lib/session";
import { confirmAction, Loaded, Menu, Page, PageHeader, Split } from "@/ui";
import { SentPill, useBeside } from "./pieces";
import { copyUrl } from "./report-draft";
import { ReportSheet } from "./ReportSheet";
import { SendReport } from "./SendReport";
import { periodText } from "./words";

const LIST = "/gestion/reportes/clientes";
const BACK = { href: LIST, label: "Reportes a clientes" };

export default function Report() {
  const { id } = useParams<"id">();
  const report = useApi<ClientReportDetail>(`/client-reports/${id}`);
  useTitle(report.data?.title);
  return (
    <Page width="wide">
      {report.data ? null : <PageHeader title="Reporte" back={BACK} />}
      <Loaded of={report}>{(data) => <ReportView key={data.id} report={data} onSaved={report.set} />}</Loaded>
    </Page>
  );
}

function ReportView({ report, onSaved }: { report: ClientReportDetail; onSaved: (report: ClientReportDetail) => void }) {
  const me = useMe();
  const beside = useBeside();
  const { id, title, data, clientName, createdAt, createdByName, sentAt } = report;
  const remove = useAction(() => api.delete<Ok>(`/client-reports/${id}`), {
    ok: "Reporte eliminado",
    onDone: () => void navigate(LIST, { replace: true }).then(() => refresh("/client-reports", "/clients"))
  });
  const askRemove = async () => {
    const body = sentAt
      ? `Ya se mandó el ${dateLong(sentAt)}. El cliente se queda con el archivo que recibió, pero aquí ya no vas a poder verlo.`
      : "No se ha mandado. Se borra por completo y no se puede deshacer.";
    if (await confirmAction({ title: `¿Eliminar "${title}"?`, body, confirm: "Eliminar reporte", danger: true })) {
      void remove.run();
    }
  };
  const sheet = <ReportSheet data={data} />;
  const send = <SendReport report={report} onSaved={onSaved} />;
  return (
    <>
      <PageHeader
        title={`Reporte para ${clientName ?? listText(data.serviceNames)}`}
        back={BACK}
        badge={<SentPill of={report} />}
        lead={`Cuenta lo que pasó ${periodText(report.from, report.to)}. Se hizo el ${dateLong(createdAt)}${
          createdByName ? ` y lo preparó ${createdByName}` : ""
        }. Sus números ya no cambian.`}
        actions={
          <Menu
            label="Más acciones"
            boxed
            items={[
              { label: "Hacer otro a partir de este", icon: FilePlus2, href: copyUrl(report) },
              // Administración los elimina todos. Los demás, el suyo: si el nombre coincide con otro, la API lo impide y dice por qué.
              (isAdmin(me) || createdByName === me.name) && { label: "Eliminar reporte", icon: Trash2, danger: true, onSelect: () => void askRemove() }
            ]}
          />
        }
      />
      {beside ? (
        <Split side={send} width={360} sticky>
          {sheet}
        </Split>
      ) : (
        <>
          {send}
          {sheet}
        </>
      )}
    </>
  );
}
