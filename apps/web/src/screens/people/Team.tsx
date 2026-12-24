"use client";

/** Administradores: quiénes son y qué puede hacer cada quien. Solo la ve la superadministración. */
import { Columns3, ShieldPlus, Users } from "lucide-react";
import type { PermissionCatalog, StaffRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { useMedia } from "@/lib/hooks";
import { useQuery } from "@/lib/router";
import { Button, DataTable, Loaded, Page, PageHeader, Segments } from "@/ui";
import { loginColumn, personColumn, powersColumn } from "./staff/cells";
import { Compare } from "./staff/Compare";
import { useNewStaff } from "./staff/NewStaff";
import { StaffDetail } from "./staff/StaffDetail";

const HOME = "/gestion/equipo";
const detail = (id: string) => `${HOME}?ver=${id}`;

export default function Team() {
  const [{ ver }, setQuery] = useQuery({ ver: "" });
  // Aquí arriba, para que el enlace de acceso siga a la vista cuando atrás ya se abrió su ficha.
  const create = useNewStaff("ADMIN", (id) => setQuery({ ver: id }, { push: true }));
  return (
    <Page width="wide">
      {ver ? <StaffDetail id={ver} back={{ href: HOME, label: "Administradores" }} /> : <Everyone onCreate={create.open} />}
      {create.dialogs}
    </Page>
  );
}

function Everyone({ onCreate }: { onCreate: () => void }) {
  const [{ vista }, setQuery] = useQuery({ vista: "personas" });
  const staff = useApi<StaffRow[]>("/staff", { role: "ADMIN" });
  const catalog = useApi<PermissionCatalog>("/permissions");
  // En el teléfono no cabe una columna por persona: ahí basta con abrir a cada quien.
  const roomy = useMedia("(min-width: 900px)");
  return (
    <>
      <PageHeader
        title="Administradores"
        lead={catalog.data ? `Cada quien ve y hace solo lo que le permitas. Son ${catalog.data.items.length} permisos, y se cambian cuando quieras.` : null}
        actions={
          <Button variant="primary" icon={ShieldPlus} onClick={onCreate}>
            Nombrar administrador
          </Button>
        }
      />
      {roomy ? (
        <Segments
          label="Cómo verlos"
          value={vista === "comparar" ? "comparar" : "personas"}
          onChange={(next) => setQuery({ vista: next })}
          items={[
            { key: "personas", label: "Personas", icon: Users },
            { key: "comparar", label: "Comparar permisos", icon: Columns3 }
          ]}
        />
      ) : null}
      <Loaded of={staff}>
        {(people) => (
          <Loaded of={catalog}>
            {(all) =>
              roomy && vista === "comparar" ? (
                <Compare people={people} catalog={all} href={(person) => detail(person.id)} />
              ) : (
                <DataTable
                  label="Administradores"
                  rows={people}
                  rowKey={(row) => row.id}
                  href={(row) => detail(row.id)}
                  columns={[personColumn, powersColumn(all), loginColumn]}
                />
              )
            }
          </Loaded>
        )}
      </Loaded>
    </>
  );
}
