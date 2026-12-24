"use client";

/** Los renglones de la bitácora, por día y del más reciente al más viejo. */
import {
  Award,
  BookOpen,
  Building2,
  ChartColumn,
  ClipboardList,
  FileText,
  GraduationCap,
  History,
  LifeBuoy,
  MapPin,
  Megaphone,
  Milestone,
  Presentation,
  Settings,
  ShieldCheck,
  Users,
  type LucideIcon
} from "lucide-react";
import type { AuditRow, AuditTarget, Me } from "@/lib/contract";
import { dateLong, dayKey, timeText } from "@/lib/format";
import { can, isSuperAdmin, useMe } from "@/lib/session";
import { Card, IconTile, List, ListItem, Pill } from "@/ui";
import { dayName } from "../operations/words";
import styles from "./audit.module.css";

/** Por cómo empieza la acción, con el icono que esa cosa lleva en el menú. Gana la primera que coincida. */
const ICONS: Array<[start: string, icon: LucideIcon]> = [
  ["USER_PERMISSIONS", ShieldCheck],
  ["USER_ROLE", ShieldCheck],
  ["USER", Users],
  ["ENROLLMENT", ClipboardList],
  ["TRAINING_SESSION", Presentation],
  ["EXAM", LifeBuoy],
  ["REINFORCEMENT", LifeBuoy],
  ["COURSE", BookOpen],
  ["SURVEY", GraduationCap],
  ["CERTIFICATE", Award],
  ["CLIENT_REPORT", FileText],
  ["CLIENT", Building2],
  ["SERVICE", MapPin],
  ["JOB_PROFILE", Milestone],
  ["REPORT", ChartColumn],
  ["ANNOUNCEMENT", Megaphone],
  ["NOTIFICATION", Megaphone],
  ["SETTINGS", Settings]
];
const iconOf = (action: string) => ICONS.find(([start]) => action.startsWith(start))?.[1] ?? History;

type Door = { href: (id: string) => string; allow?: (me: Me) => boolean };

/** En qué pantalla se ve cada cosa y quién la puede abrir. Una asignación no tiene pantalla propia. */
const DOORS: Record<AuditTarget, Door | null> = {
  USER: { href: (id) => `/gestion/personas/${id}`, allow: (me) => can(me, "PEOPLE_VIEW") },
  COURSE: { href: (id) => `/gestion/cursos/${id}` },
  ENROLLMENT: null,
  SESSION: { href: (id) => `/gestion/sesiones/${id}` },
  CLIENT: { href: (id) => `/gestion/clientes/${id}`, allow: (me) => can(me, "CLIENTS_MANAGE", "CLIENT_REPORTS") },
  SERVICE: { href: (id) => `/gestion/servicios/${id}` },
  JOB_PROFILE: { href: () => "/gestion/puestos", allow: (me) => can(me, "CLIENTS_MANAGE") },
  CLIENT_REPORT: { href: (id) => `/gestion/reportes/clientes/${id}`, allow: (me) => can(me, "CLIENT_REPORTS") },
  SIGNATORY: { href: () => "/gestion/constancias", allow: (me) => can(me, "CERTIFICATES_DESIGN") },
  CERTIFICATE_TEMPLATE: { href: () => "/gestion/constancias", allow: (me) => can(me, "CERTIFICATES_DESIGN") },
  ANNOUNCEMENT: { href: () => "/gestion/avisos", allow: (me) => can(me, "ANNOUNCEMENTS_PUBLISH") },
  EMAIL_RULE: { href: () => "/gestion/avisos", allow: (me) => can(me, "ANNOUNCEMENTS_PUBLISH") },
  SETTINGS: { href: () => "/gestion/ajustes", allow: isSuperAdmin }
};

/** A dónde lleva el renglón. Lo que se eliminó ya no tiene pantalla. */
function hrefOf({ action, targetType, targetId }: AuditRow, me: Me): string | null {
  const door = targetType && DOORS[targetType];
  return door && targetId && !action.endsWith("_DELETED") && (door.allow?.(me) ?? true) ? door.href(targetId) : null;
}

/** Su nombre ya va arriba: "Ana Rivera activó su cuenta" se queda en "Activó su cuenta". */
function whatText({ actorName, summary }: AuditRow): string {
  const text = actorName && summary.startsWith(`${actorName} `) ? summary.slice(actorName.length + 1) : summary;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function byDay(rows: readonly AuditRow[]): Array<[string, AuditRow[]]> {
  const days = new Map<string, AuditRow[]>();
  for (const row of rows) {
    const day = dayKey(row.date);
    days.set(day, [...(days.get(day) ?? []), row]);
  }
  return [...days];
}

/** "Hoy", "Lunes 21 de diciembre", y con su año lo que no es de este. */
const dayTitle = (date: string) => (dayKey(date).slice(0, 4) === dayKey(new Date()).slice(0, 4) ? dayName(date) : dateLong(date));

export function AuditDays({ rows }: { rows: readonly AuditRow[] }) {
  const me = useMe();
  return (
    <div className={styles.days}>
      {byDay(rows).map(([day, items]) => {
        const name = dayTitle(items[0]!.date);
        return (
          <section key={day} className={styles.day}>
            <h2>{name}</h2>
            <Card flush>
              <List label={name}>
                {items.map((row) => {
                  const href = hrefOf(row, me);
                  return (
                    <ListItem
                      key={row.id}
                      start={<IconTile icon={iconOf(row.action)} />}
                      title={row.actorName ?? "La plataforma"}
                      detail={whatText(row)}
                      status={
                        <span className={styles.when}>
                          <Pill>{row.actionLabel}</Pill>
                          <time dateTime={row.date}>{timeText(row.date)}</time>
                        </span>
                      }
                      // Donde no hay flecha se deja su lugar, para que las horas queden en columna.
                      end={href ? null : <span className={styles.noArrow} />}
                      href={href}
                    />
                  );
                })}
              </List>
            </Card>
          </section>
        );
      })}
    </div>
  );
}
