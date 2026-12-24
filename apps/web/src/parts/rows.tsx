"use client";

/**
 * Renglones que salen en más de una pantalla: lo que hay que atender, una sesión, un refuerzo,
 * un servicio, una constancia, un intento de examen. Van dentro de `<Card flush><List>`.
 */
import type { ReactNode } from "react";
import {
  Award,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  ClipboardList,
  Eye,
  FileClock,
  Hammer,
  Info,
  Mail,
  Search,
  TriangleAlert,
  Users,
  type LucideIcon
} from "lucide-react";
import type { ActivityItem, AttemptRow, CertificateCard, ReinforcementRow, ServiceRow, SessionRow, TaskItem } from "@/lib/contract";
import { agoText, dateShort, dayKey, listText, percentText, plural, scoreText, timeText } from "@/lib/format";
import {
  AttemptPill,
  Avatar,
  CertificatePill,
  cx,
  IconTile,
  LightPill,
  List,
  ListItem,
  Meter,
  Pill,
  ReinforcementPill,
  SessionPill,
  SiteOrdersPill,
  type FillTone,
  type TileTone
} from "@/ui";
import styles from "./rows.module.css";

const dots = (...parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(" · ");

// ---------------------------------------------------------------------------
// Qué atender
// ---------------------------------------------------------------------------

const TASK_TONE: Record<TaskItem["tone"], TileTone> = { RED: "bad", YELLOW: "warn", INFO: "info" };
/** Por la palabra con la que empieza su clave. Las que no estén salen con un icono general. */
const TASK_ICON: Array<[RegExp, LucideIcon]> = [
  [/reinforc/i, Hammer],
  [/overdue|due|expir|deadline/i, CalendarClock],
  [/certificat/i, Award],
  [/order|consign/i, ClipboardList],
  [/review|course/i, Eye],
  [/invit|people|person/i, Users],
  [/mail|email/i, Mail],
  [/session/i, FileClock]
];

/** Lo que espera a que alguien haga algo, con cuántos son y a dónde ir. */
export const TaskList = ({ tasks }: { tasks: TaskItem[] }) => (
  <List label="Qué atender">
    {tasks.map((task) => (
      <ListItem
        key={task.key}
        start={<IconTile icon={TASK_ICON.find(([pattern]) => pattern.test(task.key))?.[1] ?? TriangleAlert} tone={TASK_TONE[task.tone]} />}
        title={task.label}
        detail={task.detail}
        end={<span className={styles.count}>{task.count}</span>}
        href={task.href}
      />
    ))}
  </List>
);

const ACTIVITY: Record<ActivityItem["tone"], [LucideIcon, TileTone]> = {
  GREEN: [CircleCheck, "ok"],
  RED: [CircleAlert, "bad"],
  INFO: [Info, "neutral"]
};

/** Lo último que pasó. */
export const ActivityList = ({ items }: { items: ActivityItem[] }) => (
  <List label="Lo último que pasó">
    {items.map((item) => (
      <ListItem
        key={item.id}
        start={<IconTile icon={ACTIVITY[item.tone][0]} tone={ACTIVITY[item.tone][1]} />}
        title={item.title}
        detail={dots(item.detail, agoText(item.date))}
        href={item.href}
      />
    ))}
  </List>
);

// ---------------------------------------------------------------------------
// Capacitación en sitio
// ---------------------------------------------------------------------------

const MONTH = new Intl.DateTimeFormat("es-MX", { month: "short", timeZone: "America/Mexico_City" });

/** El día como hoja de calendario. */
export function DayTile({ date, off }: { date: string; /** Ya pasó o se canceló. */ off?: boolean }) {
  return (
    <span className={cx(styles.day, off && styles.off)} aria-hidden>
      <small>{MONTH.format(new Date(date)).replace(".", "")}</small>
      <strong>{Number(dayKey(date).slice(8))}</strong>
    </span>
  );
}

export const placeText = (session: Pick<SessionRow, "place" | "meetingUrl">) => session.place ?? (session.meetingUrl ? "En línea" : null);

export function SessionItem({ session, href, end }: { session: SessionRow; href?: string | null; end?: ReactNode }) {
  return (
    <ListItem
      start={<DayTile date={session.startsAt} off={session.status !== "SCHEDULED"} />}
      title={session.title}
      detail={dots(timeText(session.startsAt), placeText(session), session.service?.name, session.instructor?.name)}
      status={session.status === "SCHEDULED" ? undefined : <SessionPill of={session.status} />}
      end={end}
      href={href}
    />
  );
}

// ---------------------------------------------------------------------------
// Refuerzos
// ---------------------------------------------------------------------------

/** Los temas en los que quedó por debajo del mínimo, del más flojo al menos. */
export const weakTopics = (row: Pick<ReinforcementRow, "topics" | "passingPercent">) =>
  row.topics.filter((topic) => topic.percent < row.passingPercent).map((topic) => topic.topic);

export function ReinforcementItem({ row, hidePerson }: { row: ReinforcementRow; hidePerson?: boolean }) {
  const weak = weakTopics(row);
  return (
    <ListItem
      start={hidePerson ? <IconTile icon={Hammer} tone={row.status === "PENDING" ? "warn" : "neutral"} /> : <Avatar person={row.person} />}
      title={hidePerson ? row.course.title : row.person.name}
      detail={
        <>
          {hidePerson ? null : (
            <>
              {dots(row.course.title, row.service?.name)}
              <br />
            </>
          )}
          {weak.length > 0 ? `${row.status === "PENDING" ? "Le falta" : "Falló en"}: ${listText(weak, 2)}` : `Sacó ${percentText(row.scorePercent)}`}
        </>
      }
      status={
        row.status === "PENDING" ? (
          <Pill tone={row.daysOpen >= 7 ? "bad" : "warn"} icon={Hammer}>
            {row.daysOpen <= 0 ? "Desde hoy" : row.daysOpen === 1 ? "Desde ayer" : `Hace ${row.daysOpen} días`}
          </Pill>
        ) : (
          <ReinforcementPill of={row.status} />
        )
      }
      href={`/gestion/refuerzos/${row.id}`}
    />
  );
}

// ---------------------------------------------------------------------------
// Servicios
// ---------------------------------------------------------------------------

const LIGHT_FILL: Record<ServiceRow["compliance"]["light"], FillTone> = { GREEN: "ok", YELLOW: "warn", RED: "bad", NONE: "mute" };

/** Un servicio con su semáforo y cuánta de su gente está lista. */
export function ServiceItem({ service, hideClient }: { service: ServiceRow; hideClient?: boolean }) {
  const { compliance } = service;
  return (
    <ListItem
      title={service.name}
      detail={
        <span className={styles.service}>
          <span>
            {dots(!hideClient && service.client?.name, service.people > 0 ? `${service.ready} de ${plural(service.people, "persona lista", "personas listas")}` : "Sin personas")}
          </span>
          {compliance.assigned > 0 ? <Meter value={compliance.percent} text={null} tone={LIGHT_FILL[compliance.light]} ariaLabel="Cumplimiento" /> : null}
          {service.siteOrders === "PUBLISHED" ? null : <SiteOrdersPill of={service.siteOrders} />}
        </span>
      }
      status={compliance.light === "NONE" ? undefined : <LightPill of={compliance.light} />}
      end={<span className={styles.percent}>{compliance.assigned > 0 ? percentText(compliance.percent) : ""}</span>}
      href={`/gestion/servicios/${service.id}`}
    />
  );
}

// ---------------------------------------------------------------------------
// Constancias y exámenes
// ---------------------------------------------------------------------------

/** Una constancia. `name` pone de quién es, para cuando la lista es de varias personas. */
export function CertificateItem({ certificate, name, href, end }: { certificate: CertificateCard; name?: boolean; href?: string | null; end?: ReactNode }) {
  return (
    <ListItem
      start={<IconTile icon={Award} tone={certificate.status === "REVOKED" ? "bad" : certificate.current ? "red" : "neutral"} />}
      title={name ? certificate.personName : certificate.course.title}
      detail={
        <>
          {name ? (
            <>
              {certificate.course.title}
              <br />
            </>
          ) : null}
          <span className={styles.folio}>{certificate.folio}</span>
          {` · ${dateShort(certificate.issuedAt)}`}
        </>
      }
      status={<CertificatePill of={certificate} />}
      end={end}
      href={href === undefined ? `/constancias/${certificate.id}` : href}
    />
  );
}

/** Un intento de examen, para el personal. */
export function AttemptItem({ attempt, href }: { attempt: AttemptRow; href?: string | null }) {
  return (
    <ListItem
      start={<IconTile icon={attempt.status === "PASSED" ? CircleCheck : Search} tone={attempt.status === "PASSED" ? "ok" : attempt.status === "FAILED" ? "bad" : "neutral"} />}
      title={attempt.courseTitle}
      detail={dots(attempt.quizTitle === attempt.courseTitle ? null : attempt.quizTitle, agoText(attempt.submittedAt ?? attempt.startedAt), attempt.timedOut && "Se le acabó el tiempo")}
      status={<AttemptPill of={attempt.status} />}
      end={<span className={styles.percent}>{scoreText(attempt.scorePercent)}</span>}
      href={href === undefined ? `/gestion/intentos/${attempt.id}` : href}
    />
  );
}
