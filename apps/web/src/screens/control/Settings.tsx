"use client";

/** Ajustes de la plataforma. Cada uno se lee en una frase y se cambia en su propia ventana. */
import { useState } from "react";
import type { OrgSettings, SystemStatus } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { Bones, Card, Grid, IconTile, List, ListItem, Loaded, Page, PageHeader, Section } from "@/ui";
import { Altered } from "../dashboards/Platform";
import { LightSetting } from "./LightSetting";
import { SETTINGS, type SettingKey } from "./settings-words";
import { CertificatesSetting, DeadlinesSetting, ExamSetting, QuietSetting, SupportSetting, SurveysSetting } from "./SettingForms";
import { SystemState } from "./SystemState";

const ORDER = ["exam", "light", "deadlines", "certificates", "surveys", "quietHours", "support"] as const satisfies readonly SettingKey[];

export default function Settings() {
  const settings = useApi<OrgSettings>("/settings");
  const status = useApi<SystemStatus>("/settings/status");
  const [editing, setEditing] = useState<SettingKey | null>(null);
  return (
    <Page width="wide">
      <PageHeader title="Ajustes" lead="Las reglas que valen para toda la plataforma. Cada cambio queda en la bitácora." />
      {status.data ? <Altered certificates={status.data.certificates} /> : null}
      <Grid min={440} gap={6}>
        <Section title="Reglas" lead="Toca una para cambiarla.">
          <Loaded of={settings} loading={<Bones rows={7} height={76} />}>
            {(data) => (
              <Card flush>
                <List label="Reglas de la plataforma">
                  {ORDER.map((key) => (
                    <Rule key={key} section={key} settings={data} onClick={() => setEditing(key)} />
                  ))}
                </List>
              </Card>
            )}
          </Loaded>
        </Section>
        <SystemState of={status} />
      </Grid>
      {settings.data && editing ? <Editing section={editing} settings={settings.data} onClose={() => setEditing(null)} onSaved={settings.set} /> : null}
    </Page>
  );
}

function Rule<K extends SettingKey>({ section, settings, onClick }: { section: K; settings: OrgSettings; onClick: () => void }) {
  const { title, icon, now } = SETTINGS[section];
  return <ListItem start={<IconTile icon={icon} />} title={title} detail={now(settings[section])} onClick={onClick} />;
}

function Editing({ section, settings, ...props }: { section: SettingKey; settings: OrgSettings; onClose: () => void; onSaved: (settings: OrgSettings) => void }) {
  switch (section) {
    case "exam":
      return <ExamSetting value={settings.exam} {...props} />;
    case "light":
      return <LightSetting value={settings.light} {...props} />;
    case "deadlines":
      return <DeadlinesSetting value={settings.deadlines} {...props} />;
    case "certificates":
      return <CertificatesSetting value={settings.certificates} {...props} />;
    case "surveys":
      return <SurveysSetting value={settings.surveys} {...props} />;
    case "quietHours":
      return <QuietSetting value={settings.quietHours} {...props} />;
    case "support":
      return <SupportSetting value={settings.support} {...props} />;
  }
}
