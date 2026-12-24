"use client";

/** Constancias: las que ya salieron y en qué va su papel, las que faltan por emitir y cómo se ven. */
import { Award, Clock, Palette, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Me, PendingCertificate } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { useQuery } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { Page, PageHeader, Stack, Tabs } from "@/ui";
import { CertificateList } from "./CertificateList";
import { Design } from "./Design";
import { Pending } from "./Pending";

type View = "" | "pendientes" | "diseno";
const VIEWS: Array<{ key: View; label: string; icon: LucideIcon; allow: (me: Me) => boolean; show: () => ReactNode }> = [
  { key: "", label: "Todas", icon: Award, allow: (me) => can(me, "PEOPLE_VIEW"), show: () => <CertificateList /> },
  { key: "pendientes", label: "Por emitir", icon: Clock, allow: (me) => can(me, "CERTIFICATES_ISSUE"), show: () => <Pending /> },
  { key: "diseno", label: "Diseño", icon: Palette, allow: (me) => can(me, "CERTIFICATES_DESIGN"), show: () => <Design /> }
];

export default function Certificates() {
  const me = useMe();
  // Con `page`, cambiar de pestaña regresa a la primera hoja.
  const [query, setQuery] = useQuery({ vista: "", page: "1" });
  const pending = useApi<PendingCertificate[]>(can(me, "CERTIFICATES_ISSUE") ? "/certificates/pending" : null);
  const views = VIEWS.filter((view) => view.allow(me));
  const view = views.find(({ key }) => key === query.vista) ?? views[0];
  return (
    <Page width="wide">
      <PageHeader title="Constancias" />
      {views.length > 1 ? (
        <Tabs
          label="Constancias"
          value={view?.key ?? ""}
          onChange={(vista) => setQuery({ vista })}
          items={views.map(({ key, label, icon }) => ({ key, label, icon, ...(key === "pendientes" ? { pending: pending.data?.length } : {}) }))}
        >
          <Stack gap={5}>{view?.show()}</Stack>
        </Tabs>
      ) : (
        view?.show()
      )}
    </Page>
  );
}
