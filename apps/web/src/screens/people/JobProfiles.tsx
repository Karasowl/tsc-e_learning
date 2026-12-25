"use client";

/** Puestos: la ruta para crecer, qué pide cada escalón y quién ya puede subir. */
import { useState } from "react";
import { Milestone, Plus } from "lucide-react";
import type { JobProfile } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { plural } from "@/lib/format";
import { useQuery } from "@/lib/router";
import { Button, Empty, Loaded, Page, PageHeader, Refreshing, Section, Stack } from "@/ui";
import { JobProfileForm } from "./JobProfileForm";
import { JobProfilePeople } from "./JobProfilePeople";
import { JobProfileStep, UnusedProfile } from "./JobProfileStep";
import styles from "./job-profiles.module.css";

export default function JobProfiles() {
  const [{ ver }] = useQuery({ ver: "" });
  const profiles = useApi<JobProfile[]>("/job-profiles");
  const [editing, setEditing] = useState<JobProfile | "new" | null>(null);
  const form = editing ? (
    <JobProfileForm profile={editing === "new" ? undefined : editing} all={profiles.data ?? []} onClose={() => setEditing(null)} />
  ) : null;
  if (ver) {
    return (
      <Page width="wide">
        <JobProfilePeople id={ver} profiles={profiles} onEdit={setEditing} />
        {form}
      </Page>
    );
  }
  return (
    <Page>
      <PageHeader
        title="Puestos"
        lead="La ruta para crecer en TSC: qué cursos pide cada puesto y quién ya puede subir."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setEditing("new")}>
            Nuevo puesto
          </Button>
        }
      />
      <Loaded
        of={profiles}
        empty={(all) =>
          all.length === 0 && (
            <Empty icon={Milestone} title="Todavía no hay puestos">
              Empieza por el de quien va entrando, por ejemplo Guardia, y agrega después a los que puede subir. Los cursos de cada puesto se le asignan solos a su gente.
            </Empty>
          )
        }
      >
        {(all) => (
          <Refreshing on={profiles.refreshing}>
            <Steps all={all} onEdit={setEditing} />
          </Refreshing>
        )}
      </Loaded>
      {form}
    </Page>
  );
}

function Steps({ all, onEdit }: { all: JobProfile[]; onEdit: (profile: JobProfile) => void }) {
  const [used, unused] = [all.filter((profile) => profile.active), all.filter((profile) => !profile.active)];
  return (
    <Stack gap={8}>
      {used.length > 0 ? (
        <ol className={styles.route}>
          {used.map((profile) => (
            <JobProfileStep key={profile.id} profile={profile} all={all} onEdit={() => onEdit(profile)} />
          ))}
        </ol>
      ) : (
        <Empty icon={Milestone} title="Ningún puesto está en uso">
          Vuelve a usar alguno de abajo o agrega uno nuevo.
        </Empty>
      )}
      {unused.length > 0 ? (
        <Section title="Ya no se usan" lead={`${plural(unused.length, "puesto que no sale", "puestos que no salen")} al dar de alta ni en la ruta.`}>
          <ul className={styles.unused}>
            {unused.map((profile) => (
              <UnusedProfile key={profile.id} profile={profile} />
            ))}
          </ul>
        </Section>
      ) : null}
    </Stack>
  );
}
