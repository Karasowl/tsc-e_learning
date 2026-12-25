"use client";

/** Alguien del personal: qué puede hacer y, si capacita, cómo lo evalúan. */
import { MailWarning, UserX } from "lucide-react";
import type { AccessClosed, PermissionCatalog, StaffRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { firstName, phoneText, plural } from "@/lib/format";
import { useQuery, useTitle } from "@/lib/router";
import { Avatar, Button, Callout, Card, Facts, Loaded, Menu, PageHeader, ROLE_LABEL, Split, Tabs } from "@/ui";
import { LastLogin } from "./cells";
import { Permissions } from "./Permissions";
import { useStaffActions } from "./staff-actions";
import styles from "./staff.module.css";
import { SurveyResults } from "./SurveyResults";

type Back = { href: string; label: string };

export function StaffDetail({ id, back }: { id: string; back: Back }) {
  const person = useApi<StaffRow>(`/staff/${id}`);
  const catalog = useApi<PermissionCatalog>("/permissions");
  return (
    <>
      {person.data && catalog.data ? null : <PageHeader title="Permisos" back={back} />}
      <Loaded of={person}>
        {(row) => <Loaded of={catalog}>{(all) => <Detail key={id} person={row} catalog={all} back={back} onSaved={person.set} />}</Loaded>}
      </Loaded>
    </>
  );
}

function Detail({ person, catalog, back, onSaved }: { person: StaffRow; catalog: PermissionCatalog; back: Back; onSaved: (next: StaffRow) => void }) {
  const [query, setQuery] = useQuery({ vista: "permisos" });
  const actions = useStaffActions(person, back.href);
  useTitle(person.name);
  const teaches = person.roles.includes("TEACHER");
  const roles = person.roles.filter((role) => role !== "STUDENT").map((role) => ROLE_LABEL[role]);
  const onPermissions = (saved: StaffRow & AccessClosed) => {
    onSaved(saved);
    void actions.access.renew(saved, saved);
  };
  const body = (
    <Split width={300} sticky side={<Data person={person} />}>
      {teaches && query.vista === "evaluacion" ? (
        <SurveyResults instructorId={person.id} />
      ) : (
        <Permissions key={person.roles.join()} person={person} catalog={catalog} onSaved={onPermissions} />
      )}
    </Split>
  );
  return (
    <>
      <PageHeader
        back={back}
        title={
          <span className={styles.name}>
            <Avatar person={person} size={52} />
            {person.name}
          </span>
        }
        lead={[roles.join(" e "), person.jobTitle].filter(Boolean).join(" · ")}
        actions={actions.items.length > 0 ? <Menu boxed label={`Más acciones para ${person.name}`} items={actions.items} /> : null}
      />
      {actions.access.dialog}
      <AccountNotice person={person} onAccess={actions.sendAccess} onReactivate={actions.reactivate} busy={actions.busy} />
      {teaches ? (
        <Tabs
          label="Apartados"
          value={query.vista}
          onChange={(vista) => setQuery({ vista })}
          items={[
            { key: "permisos", label: "Qué puede hacer" },
            { key: "evaluacion", label: "Evaluación" }
          ]}
        >
          {body}
        </Tabs>
      ) : (
        body
      )}
    </>
  );
}

function Data({ person }: { person: StaffRow }) {
  return (
    <Card>
      <Facts
        items={[
          person.roles.includes("TEACHER") && ["Cursos que imparte", plural(person.courses, "curso", "cursos")],
          person.roles.includes("TEACHER") && ["Servicios a su cargo", plural(person.services, "servicio", "servicios")],
          ["Celular", person.phone ? <a href={`tel:+52${person.phone}`}>{phoneText(person.phone)}</a> : null],
          ["Correo", person.email ? <a href={`mailto:${person.email}`}>{person.email}</a> : null],
          ["Última vez que entró", <LastLogin person={person} />]
        ]}
      />
    </Card>
  );
}

function AccountNotice({
  person,
  onAccess,
  onReactivate,
  busy
}: {
  person: StaffRow;
  onAccess: (() => void) | null;
  onReactivate: (() => Promise<void>) | null;
  busy: boolean;
}) {
  if (person.status === "DISABLED") {
    return (
      <Callout
        tone="warn"
        icon={UserX}
        title="Su cuenta está suspendida"
        action={
          onReactivate ? (
            <Button size="sm" busy={busy} onClick={() => void onReactivate()}>
              Reactivar cuenta
            </Button>
          ) : null
        }
      >
        No puede entrar. Si la reactivas, vuelve con estos mismos permisos.
      </Callout>
    );
  }
  if (person.status === "INVITED") {
    return (
      <Callout
        tone="warn"
        icon={MailWarning}
        title={`${firstName(person.name)} todavía no entra por primera vez`}
        action={
          onAccess ? (
            <Button size="sm" busy={busy} onClick={onAccess}>
              Mandarle su acceso
            </Button>
          ) : null
        }
      >
        Ya puedes dejar listos sus permisos. Con su enlace pone su contraseña y entra.
      </Callout>
    );
  }
  return null;
}
