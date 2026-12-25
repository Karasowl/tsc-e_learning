"use client";

/** Los bloques del inicio que van debajo de lo que sigue. El que no tiene nada que decir no sale. */
import { useState } from "react";
import { CalendarClock, CalendarX, CircleCheck, Flame, MapPin, Megaphone, RotateCcw, TriangleAlert, Video } from "lucide-react";
import type { AnnouncementItem, CourseCard, LearnerHome } from "@/lib/contract";
import { agoText, daysUntil, dueText, numberText, plural } from "@/lib/format";
import { Link } from "@/lib/router";
import { CourseTile } from "@/parts/course";
import { SessionItem } from "@/parts/rows";
import { Button, Card, cx, Grid, IconTile, List, ListItem, Meter, Pill, Section, StepsMeter, type FillTone, type Tone } from "@/ui";
import { courseOf } from "./HomeNext";
import { isDone, isOff } from "./progress";
import { useRenew } from "./useRenew";
import { dots } from "./words";
import styles from "./home.module.css";

type Standing = { label: string; tone: Tone; fill: FillTone; icon: typeof CircleCheck };

/**
 * Cómo va, dicho para la persona. El semáforo de TSC mide cuánto falta por acreditar, y a quien le
 * acaban de asignar sus cursos le saldría en rojo sin deber nada. Aquí el rojo es solo de lo vencido.
 */
function standing({ assigned, accredited, overdue }: LearnerHome["summary"]): Standing {
  if (overdue > 0) {
    return { label: "Ponte al día", tone: "bad", fill: "bad", icon: TriangleAlert };
  }
  return accredited >= assigned
    ? { label: "Vas al corriente", tone: "ok", fill: "ok", icon: CircleCheck }
    : { label: "Vas a tiempo", tone: "info", fill: "blue", icon: CalendarClock };
}

export function Progress({ summary }: { summary: LearnerHome["summary"] }) {
  const { assigned, accredited, overdue } = summary;
  if (assigned === 0) {
    return null;
  }
  const { label, tone, fill, icon } = standing(summary);
  return (
    <Card>
      <div className={styles.progress}>
        <div>
          <h2>Cursos al día</h2>
          <Pill tone={tone} icon={icon}>
            {label}
          </Pill>
        </div>
        <p className={styles.figure}>
          {numberText(accredited)} de {numberText(assigned)}
        </p>
        <StepsMeter done={accredited} total={assigned} tone={fill} label="Cursos al día" />
        {overdue > 0 ? (
          <Link href="/cursos" className={styles.overdue}>
            <CalendarX aria-hidden />
            {plural(overdue, "curso fuera de plazo", "cursos fuera de plazo")}
          </Link>
        ) : null}
      </div>
    </Card>
  );
}

export function Rank({ rank, streak, canStudy }: Pick<LearnerHome, "rank" | "streak"> & { canStudy: boolean }) {
  const { days, activeToday } = streak;
  return (
    <Card tone="featured" href="/crecimiento">
      <div className={styles.rank}>
        <p className={styles.eyebrow}>Rango actual · nivel {rank.level}</p>
        <h2>{rank.name}</h2>
        <p className={styles.points}>
          <strong>{numberText(rank.xp)}</strong> {rank.xp === 1 ? "punto" : "puntos"}
        </p>
        <p className={styles.streak}>
          <Flame aria-hidden />
          <span>
            {days > 0 ? <strong>{plural(days, "día de racha", "días de racha")}</strong> : null}
            {!activeToday && canStudy ? <small>{days > 0 ? "Termina una clase hoy para no perderla." : "Termina una clase hoy y empieza tu racha."}</small> : null}
            {days === 0 && !canStudy ? <small>Sin racha por ahora</small> : null}
          </span>
        </p>
        <Meter
          value={rank.percent}
          text={null}
          ariaLabel="Avance al siguiente rango"
          detail={rank.toNext === null ? "Llegaste al rango más alto" : `${plural(rank.toNext, "punto", "puntos")} para ${rank.nextName}`}
        />
      </div>
    </Card>
  );
}

const MAX_TILES = 4;

export function ToDo({ courses, next }: { courses: CourseCard[]; next: LearnerHome["next"] }) {
  const first = next && courseOf(next, courses);
  const pending = courses.filter((course) => course !== first && !isDone(course) && !isOff(course));
  return pending.length > 0 ? (
    <Section
      title={first ? "Después de eso" : "Por hacer"}
      action={
        <Button variant="quiet" size="sm" href="/cursos">
          Ver mis cursos
        </Button>
      }
    >
      <Grid min={280}>
        {pending.slice(0, MAX_TILES).map((course) => (
          <CourseTile key={course.id} course={course} />
        ))}
      </Grid>
      {pending.length > MAX_TILES ? (
        <Button wide href="/cursos">
          Ver los otros {pending.length - MAX_TILES}
        </Button>
      ) : null}
    </Section>
  ) : null;
}

export function Sessions({ sessions, courses }: Pick<LearnerHome, "sessions" | "courses">) {
  return sessions.length > 0 ? (
    <Section title="Capacitación en sitio" icon={MapPin}>
      <Card flush>
        <List label="Tus próximas capacitaciones">
          {sessions.map((session) => {
            const days = daysUntil(session.startsAt);
            return (
              <SessionItem
                key={session.id}
                session={session}
                href={!session.meetingUrl && courses.some((course) => course.id === session.course?.id) ? `/cursos/${session.course?.id}` : null}
                end={
                  session.meetingUrl ? (
                    <Button size="sm" icon={Video} href={session.meetingUrl} target="_blank">
                      Entrar
                    </Button>
                  ) : days <= 1 ? (
                    <Pill tone="info">{days <= 0 ? "Hoy" : "Mañana"}</Pill>
                  ) : null
                }
              />
            );
          })}
        </List>
      </Card>
    </Section>
  ) : null;
}

export function News({ items }: { items: AnnouncementItem[] }) {
  return items.length > 0 ? (
    <div className={styles.newsBlock}>
      <Section title="Anuncios de TSC" icon={Megaphone}>
        <Card flush>
          <ul className={styles.news}>
            {items.map((item) => (
              <Announcement key={item.id} item={item} />
            ))}
          </ul>
        </Card>
      </Section>
    </div>
  ) : null;
}

/** De ahí en adelante se corta y se abre con un toque, para que un anuncio no empuje a los demás. */
const LONG_TEXT = 170;

function Announcement({ item: { title, body, date, authorName } }: { item: AnnouncementItem }) {
  const [open, setOpen] = useState(false);
  const long = body.length > LONG_TEXT || body.trim().split("\n").length > 4;
  return (
    <li>
      <h3>{title}</h3>
      <small>{dots(agoText(date), authorName)}</small>
      <p className={cx(long && !open && styles.clamped)}>{body.trim()}</p>
      {long ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Ver menos" : "Leer completo"}
        </button>
      ) : null}
    </li>
  );
}

export function Expiring({ items, next, courses }: { items: LearnerHome["expiring"]; next: LearnerHome["next"]; courses: CourseCard[] }) {
  const { renew, busy } = useRenew();
  const first = next && courseOf(next, courses);
  const others = items.filter((item) => item.courseId !== first?.id);
  return others.length > 0 ? (
    <Section title="Por vencer" icon={CalendarClock}>
      <Card flush>
        <List label="Lo que está por vencer">
          {others.map(({ courseId, title, validUntil, daysLeft }) => (
            <ListItem
              key={courseId}
              title={title}
              detail={dueText(daysLeft, validUntil)}
              end={
                <Button size="sm" icon={RotateCcw} busy={busy} onClick={() => void renew({ id: courseId, title, accreditedUntil: validUntil })}>
                  Renovar
                </Button>
              }
            />
          ))}
        </List>
      </Card>
    </Section>
  ) : null;
}
