"use client";

/** Expediente: quién es, cómo va y qué le falta. */
import { useState } from "react";
import { BookPlus, CircleAlert, MailWarning, UserX } from "lucide-react";
import type { PersonFile } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { firstName, numberText, percentText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { Link, useParams, useQuery, useTitle } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { AssignDialog } from "@/parts/assignments";
import { Avatar, Button, Callout, Card, LightPill, Loaded, Menu, Page, PageHeader, ROLE_LABEL, Stat, Stats, Tabs, UserPill } from "@/ui";
import { usePersonActions } from "./person-actions";
import { PersonCertificates } from "./PersonCertificates";
import { PersonCourses } from "./PersonCourses";
import { PersonData } from "./PersonData";
import { PersonExams } from "./PersonExams";
import { PersonHistory } from "./PersonHistory";
import { PersonServices } from "./PersonServices";
import styles from "./person.module.css";

const BACK = { href: "/gestion/personas", label: "Colaboradores" };

export default function Person() {
  const { id } = useParams<"id">();
  const file = useApi<PersonFile>(`/people/${id}`);
  return (
    <Page width="wide">
      {file.data ? null : <PageHeader title="Expediente" back={BACK} />}
      <Loaded of={file}>{(data) => <File key={id} file={data} />}</Loaded>
    </Page>
  );
}

type Tab = "cursos" | "examenes" | "constancias" | "servicios" | "historia";

function File({ file }: { file: PersonFile }) {
  const { person } = file;
  const me = useMe();
  const wide = useMedia("(min-width: 1280px)");
  const [query, setQuery] = useQuery({ vista: "cursos" });
  const [assigning, setAssigning] = useState(false);
  const actions = usePersonActions(file);
  useTitle(person.name);

  const suspended = person.status === "DISABLED";
  const assigns = can(me, "ASSIGNMENTS_MANAGE") && !suspended && person.roles.includes("STUDENT");
  const assign = assigns ? () => setAssigning(true) : null;
  const pending = file.reinforcements.filter((row) => row.status === "PENDING").length;
  const items: Array<{ key: Tab; label: string; count?: number; pending?: number }> = [
    { key: "cursos", label: "Cursos", count: file.assignments.length, ...(pending > 0 ? { pending } : {}) },
    { key: "examenes", label: "Exámenes", count: file.attempts.length },
    { key: "constancias", label: "Constancias", count: file.certificates.length + file.externalCertificates.length },
    { key: "servicios", label: "Servicio y sesiones" },
    ...(file.history ? [{ key: "historia" as const, label: "Historia" }] : [])
  ];
  const tab = items.find((item) => item.key === query.vista)?.key ?? "cursos";

  return (
    <>
      <PageHeader
        back={BACK}
        title={
          <span className={styles.name}>
            <Avatar person={person} size={52} />
            {person.name}
          </span>
        }
        badge={<UserPill of={person.status} />}
        lead={<Place person={person} />}
        actions={
          <>
            {assign ? (
              <Button variant="primary" icon={BookPlus} onClick={assign}>
                Asignar cursos
              </Button>
            ) : null}
            {actions.items.length > 0 ? <Menu boxed label={`Más acciones para ${person.name}`} items={actions.items} /> : null}
          </>
        }
      />
      <AccountNotice file={file} onAccess={actions.sendAccess} onReactivate={() => void actions.reactivate()} busy={actions.busy} />
      <div className={styles.file}>
        <aside className={styles.side}>
          {wide ? (
            <Card>
              <PersonData file={file} onEdit={person.canEdit ? actions.edit : null} />
            </Card>
          ) : (
            <details className={styles.fold}>
              <summary>Datos y contacto</summary>
              <PersonData file={file} onEdit={person.canEdit ? actions.edit : null} />
            </details>
          )}
        </aside>
        <div className={styles.main}>
          <Numbers file={file} />
          <Tabs label="Apartados del expediente" items={items} value={tab} onChange={(vista) => setQuery({ vista })}>
            {tab === "cursos" ? <PersonCourses file={file} onAssign={assign} /> : null}
            {tab === "examenes" ? <PersonExams file={file} /> : null}
            {tab === "constancias" ? <PersonCertificates file={file} /> : null}
            {tab === "servicios" ? <PersonServices file={file} onMove={person.canEdit && !suspended ? actions.move : null} /> : null}
            {tab === "historia" ? <PersonHistory personId={person.id} /> : null}
          </Tabs>
        </div>
      </div>
      {assigning ? <AssignDialog people={[person]} onClose={() => setAssigning(false)} /> : null}
      {actions.dialogs}
    </>
  );
}

/** "Guardia en Planta Nevado, Grupo Nevado", y qué papel tiene si es del personal. */
function Place({ person }: { person: PersonFile["person"] }) {
  const position = person.service?.position ?? person.jobTitle;
  const staff = person.roles.filter((role) => role !== "STUDENT").map((role) => ROLE_LABEL[role]);
  return (
    <>
      {[...staff, position].filter(Boolean).join(" · ")}
      {person.service ? (
        <>
          {position ? " en " : staff.length > 0 ? " · " : ""}
          <Link href={`/gestion/servicios/${person.service.id}`} className={styles.link}>
            {person.service.name}
          </Link>
          {person.service.clientName && person.service.clientName !== person.service.name ? `, ${person.service.clientName}` : ""}
        </>
      ) : person.roles.includes("STUDENT") ? (
        `${position || staff.length > 0 ? " · " : ""}Sin servicio`
      ) : null}
    </>
  );
}

/** Lo que hay que saber de su cuenta antes que nada. */
function AccountNotice({ file: { person }, onAccess, onReactivate, busy }: { file: PersonFile; onAccess: () => void; onReactivate: () => void; busy: boolean }) {
  const me = useMe();
  if (person.status === "DISABLED") {
    return (
      <Callout
        tone="warn"
        icon={UserX}
        title="Su cuenta está suspendida"
        action={
          person.canEdit ? (
            <Button size="sm" onClick={onReactivate} busy={busy}>
              Reactivar cuenta
            </Button>
          ) : null
        }
      >
        No puede entrar ni recibe avisos, y no cuenta para el cumplimiento de su servicio.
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
          person.canEdit ? (
            <Button size="sm" onClick={onAccess} busy={busy}>
              Mandarle su acceso
            </Button>
          ) : null
        }
      >
        {person.canEdit ? "Mándale su enlace por WhatsApp, o enséñale el código para que lo escanee." : "Pide a la administración que le mande su acceso."}
      </Callout>
    );
  }
  if (!person.canEdit && can(me, "PEOPLE_MANAGE")) {
    return (
      <Callout icon={CircleAlert} {...(person.id === me.id ? { action: <Button size="sm" href="/perfil">Ir a mi perfil</Button> } : {})}>
        {person.id === me.id
          ? "Este es tu expediente. Tus datos se cambian en tu perfil, y tu cuenta la administra otra persona."
          : person.roles.includes("TEACHER") && !person.roles.some((role) => role === "ADMIN" || role === "SUPERADMIN")
            ? "Es instructor. Su cuenta la cambia quien administra a los instructores."
            : "Es parte de la administración. Su cuenta solo la cambia la superadministración."}
      </Callout>
    );
  }
  return null;
}

function Numbers({ file: { person, growth, assignments } }: { file: PersonFile }) {
  const { training } = person;
  // Una cuenta suspendida no cuenta para el cumplimiento, y parte del personal no lleva cursos.
  if (person.status === "DISABLED" || (training.assigned === 0 && !person.roles.includes("STUDENT"))) {
    return null;
  }
  const pending = [
    training.overdue > 0 ? `${training.overdue} fuera de plazo` : "",
    training.reinforcement > 0 ? `${training.reinforcement} por reforzar` : ""
  ].filter(Boolean);
  return (
    <Stats>
      <Stat
        label="Cumplimiento"
        value={training.assigned > 0 ? percentText(training.percent) : "Sin datos"}
        hint={
          assignments.length === 0 ? "Todavía no tiene cursos" : training.assigned === 0 ? "Lo que lleva todavía no cuenta" : person.status === "INVITED" ? "Empieza cuando entre" : <LightPill of={training.light} />
        }
      />
      <Stat label="Acreditados" value={`${training.accredited} de ${training.assigned}`} hint="Vigentes hoy" />
      <Stat label="Por atender" value={numberText(training.overdue + training.reinforcement)} hint={pending.join(", ") || "Nada pendiente"} />
      <Stat
        label="Promedio"
        value={growth.averageScore === null ? "Sin datos" : percentText(growth.averageScore)}
        hint={growth.averageScore === null ? "Todavía no presenta exámenes" : plural(growth.hours, "hora de capacitación", "horas de capacitación")}
      />
    </Stats>
  );
}
