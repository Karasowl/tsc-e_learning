"use client";

/** Anuncios para la gente y, solo para la administración, los correos que salen solos. */
import { useState } from "react";
import { MailCheck, MailWarning, Megaphone } from "lucide-react";
import type { AnnouncementRow, EmailLogPage, Page as PageOf } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { useQuery } from "@/lib/router";
import { isAdmin, useMe } from "@/lib/session";
import { Button, Page, PageHeader, Tabs } from "@/ui";
import { AnnouncementList, type Opened } from "./AnnouncementList";
import { isRecent } from "./email-words";
import { EmailLog } from "./EmailLog";
import { EmailRules } from "./EmailRules";

export default function Announcements() {
  const admin = isAdmin(useMe());
  // Con `page`, cambiar de pestaña regresa a la primera hoja.
  const [{ vista, page }, setQuery] = useQuery({ vista: "", page: "1" });
  const view = admin && (vista === "reglas" || vista === "correos") ? vista : "";
  const [opened, setOpened] = useState<Opened>(null);
  const list = useApi<PageOf<AnnouncementRow>>(view === "" ? "/announcements" : null, { page }, { keep: true });
  const failed = useApi<EmailLogPage>(admin ? "/email-log" : null, { status: "FAILED", page: "1" });
  const recent = failed.data?.items.filter(isRecent).length;
  const announcements = <AnnouncementList list={list} opened={opened} onOpen={setOpened} />;
  return (
    <Page width="wide">
      <PageHeader
        title={admin ? "Anuncios y correos" : "Anuncios"}
        actions={
          view === "" && list.data?.total !== 0 ? (
            <Button variant="primary" icon={Megaphone} onClick={() => setOpened("new")}>
              Escribir anuncio
            </Button>
          ) : null
        }
      />
      {admin ? (
        <Tabs
          label="Anuncios y correos"
          value={view}
          onChange={(next) => setQuery({ vista: next })}
          items={[
            { key: "", label: "Anuncios", icon: Megaphone },
            { key: "reglas", label: "Correos automáticos", icon: MailCheck },
            { key: "correos", label: "Historial de correos", icon: MailWarning, ...(recent ? { pending: recent } : {}) }
          ]}
        >
          {view === "reglas" ? <EmailRules /> : view === "correos" ? <EmailLog /> : announcements}
        </Tabs>
      ) : (
        announcements
      )}
    </Page>
  );
}
