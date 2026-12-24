"use client";

/** Las listas cortas del tablero. Cada renglón abre lo suyo, y lo que no cabe está en su pantalla. */
import type { ReactNode } from "react";
import { CalendarPlus, History, Plus } from "lucide-react";
import type { ActivityItem, ClientRow, Compliance, CourseAdminRow, ReinforcementRow, ServiceRow, SessionRow } from "@/lib/contract";
import { dateBrief, daysUntil, percentText, plural } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { ActivityList, ReinforcementItem, ServiceItem, SessionItem } from "@/parts/rows";
import { Button, Card, CoursePill, Empty, LIGHT_FILL, LightPill, List, ListItem, Meter, Pill, Section } from "@/ui";
import styles from "./dashboards.module.css";

const More = ({ href, children = "Ver todos" }: { href: string; children?: string }) => (
  <Button variant="quiet" size="sm" href={href}>
    {children}
  </Button>
);

/** Un renglón con su cumplimiento, acomodado igual que el de un servicio. */
function Measured({ title, detail, of, status, href }: { title: string; detail: string; of: Compliance; status?: ReactNode; href: string }) {
  return (
    <ListItem
      title={title}
      detail={
        <span className={styles.measured}>
          <span>{detail}</span>
          {of.assigned > 0 ? <Meter value={of.percent} text={null} tone={LIGHT_FILL[of.light]} ariaLabel="Cumplimiento" /> : null}
        </span>
      }
      status={status ?? (of.light === "NONE" ? undefined : <LightPill of={of.light} />)}
      end={<span className={styles.percent}>{of.assigned > 0 ? percentText(of.percent) : ""}</span>}
      href={href}
    />
  );
}

export function Services({ services, title = "Servicios", shown }: { services: ServiceRow[]; title?: string; shown: number }) {
  const me = useMe();
  return (
    <Section title={title} action={services.length > 0 ? <More href="/gestion/servicios" /> : null}>
      {services.length > 0 ? (
        <Card flush>
          <List label={title}>
            {services.slice(0, shown).map((service) => (
              <ServiceItem key={service.id} service={service} />
            ))}
          </List>
        </Card>
      ) : (
        <Empty
          title="Todavía no hay servicios"
          action={
            can(me, "CLIENTS_MANAGE") ? (
              <Button icon={Plus} href="/gestion/servicios">
                Agregar el primero
              </Button>
            ) : null
          }
        >
          Aquí se ve cuánta gente está lista en cada lugar, empezando por el que está peor.
        </Empty>
      )}
    </Section>
  );
}

export const Clients = ({ clients, shown }: { clients: ClientRow[]; shown: number }) => (
  <Section title="Clientes" action={clients.length > 0 ? <More href="/gestion/clientes" /> : null}>
    {clients.length > 0 ? (
      <Card flush>
        <List label="Clientes">
          {clients.slice(0, shown).map((client) => (
            <Measured
              key={client.id}
              title={client.name}
              detail={[
                plural(client.people, "colaborador", "colaboradores"),
                client.lastReportAt ? `último reporte el ${dateBrief(client.lastReportAt)}` : "sin reportes mandados"
              ].join(" · ")}
              of={client.compliance}
              href={`/gestion/clientes/${client.id}`}
            />
          ))}
        </List>
      </Card>
    ) : (
      <Empty
        title="Todavía no hay clientes"
        action={
          <Button icon={Plus} href="/gestion/clientes">
            Agregar el primero
          </Button>
        }
      >
        Aquí se ve qué tan capacitada está la gente que trabaja con cada uno.
      </Empty>
    )}
  </Section>
);

/** Los cursos que imparte. Los que todavía no se publican no tienen cumplimiento que contar. */
export const Courses = ({ courses, shown }: { courses: CourseAdminRow[]; shown: number }) =>
  courses.length > 0 ? (
    <Section title="Tus cursos" action={<More href="/gestion/cursos" />}>
      <Card flush>
        <List label="Tus cursos">
          {courses.slice(0, shown).map((course) => (
            <Measured
              key={course.id}
              title={course.title}
              detail={course.people > 0 ? plural(course.people, "colaborador", "colaboradores") : "Nadie lo tiene asignado"}
              of={course.compliance}
              status={course.status === "PUBLISHED" ? undefined : <CoursePill of={course.status} />}
              href={`/gestion/cursos/${course.id}`}
            />
          ))}
        </List>
      </Card>
    </Section>
  ) : null;

/** Quienes esperan a que se les refuerce. Primero, quien lleva más tiempo. */
export const Reinforcements = ({ rows }: { rows: ReinforcementRow[] }) =>
  rows.length > 0 ? (
    <Section title="Refuerzos por hacer" action={<More href="/gestion/refuerzos" />}>
      <Card flush>
        <List label="Refuerzos por hacer">
          {rows.map((row) => (
            <ReinforcementItem key={row.id} row={row} />
          ))}
        </List>
      </Card>
    </Section>
  ) : null;

export function Sessions({ sessions }: { sessions: SessionRow[] }) {
  const me = useMe();
  const plan = can(me, "TRAINING_RELEASE") ? (
    <Button icon={CalendarPlus} href="/gestion/sesiones/nueva">
      Programar una
    </Button>
  ) : null;
  return (
    <Section title="Próximas capacitaciones" action={sessions.length > 0 ? <More href="/gestion/sesiones">Ver todas</More> : null}>
      {sessions.length > 0 ? (
        <Card flush>
          <List label="Próximas capacitaciones">
            {sessions.map((session) => {
              const days = daysUntil(session.startsAt);
              return (
                <SessionItem
                  key={session.id}
                  // En lo suyo no hace falta leer su propio nombre.
                  session={session.instructor?.id === me.id ? { ...session, instructor: null } : session}
                  href={`/gestion/sesiones/${session.id}`}
                  end={days <= 1 ? <Pill tone="info">{days <= 0 ? "Hoy" : "Mañana"}</Pill> : null}
                />
              );
            })}
          </List>
        </Card>
      ) : (
        <Empty title="No hay ninguna programada" action={plan}>
          Las que vienen salen aquí con su día, su hora y su lugar.
        </Empty>
      )}
    </Section>
  );
}

export function Recent({ items, shown }: { items: ActivityItem[]; shown: number }) {
  const me = useMe();
  return items.length > 0 ? (
    <Section title="Lo último que pasó" action={can(me, "AUDIT_VIEW") ? <More href="/gestion/bitacora">Ver la bitácora</More> : null}>
      <Card flush>
        <ActivityList items={items.slice(0, shown)} />
      </Card>
    </Section>
  ) : (
    <Section title="Lo último que pasó">
      <Empty icon={History} title="Todavía no pasa nada">
        Aquí van a salir los exámenes, los refuerzos y las constancias conforme sucedan.
      </Empty>
    </Section>
  );
}
