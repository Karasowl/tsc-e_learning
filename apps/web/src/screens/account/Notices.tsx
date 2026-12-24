"use client";

/** La bandeja, por día. Abrir uno lleva a su pantalla y lo deja leído. */
import { useEffect, useRef } from "react";
import {
  Award,
  Bell,
  BellOff,
  BookOpen,
  CalendarClock,
  CheckCheck,
  ChevronRight,
  ClipboardCheck,
  LifeBuoy,
  Megaphone,
  Presentation,
  Settings2,
  type LucideIcon
} from "lucide-react";
import { api } from "@/lib/api";
import type { Me, Notice, NoticeKind, NoticesPage } from "@/lib/contract";
import { useAction, useApi } from "@/lib/data";
import { dateLong, dateWeekday, dayKey, daysUntil, plural, timeText } from "@/lib/format";
import { usePush } from "@/lib/push";
import { Link, useQuery } from "@/lib/router";
import { isStaff, keepMe, useMe } from "@/lib/session";
import { Bones, Button, Card, cx, Empty, IconButton, IconTile, Loaded, Page, PageHeader, Pager, Refreshing } from "@/ui";
import { Announcement } from "./Announcement";
import { useHere } from "./here";
import styles from "./notices.module.css";
import { useEnablePush } from "./useEnablePush";

const ICONS: Record<NoticeKind, LucideIcon> = {
  ENROLLMENT: BookOpen,
  DEADLINE: CalendarClock,
  EXAM: ClipboardCheck,
  REINFORCEMENT: LifeBuoy,
  CERTIFICATE: Award,
  SESSION: Presentation,
  ANNOUNCEMENT: Megaphone,
  SYSTEM: Bell
};

/** El anuncio que abre este aviso. Los demás avisos llevan a otra pantalla. */
const announcementOf = ({ href }: Notice) => new URLSearchParams(href?.split("?")[1]).get("anuncio");

export default function Notices() {
  const me = useMe();
  const [query, setQuery] = useQuery({ page: "1", anuncio: "" });
  const { page: shownPage, anuncio } = query;
  const notices = useApi<NoticesPage>("/me/notices", { page: shownPage === "1" ? null : shownPage }, { keep: true, every: 60_000 });
  const { data: page, set } = notices;
  const openedHere = useRef(false);

  const tellBell = (unread: number) => {
    if (unread !== me.unreadNotices) {
      keepMe({ ...me, unreadNotices: unread });
    }
  };
  const settled = notices.refreshing || notices.problem ? undefined : page?.unread;
  useEffect(() => {
    if (settled !== undefined) {
      tellBell(settled);
    }
  }, [settled]);

  const markRead = (notice: Notice) => {
    if (!page || notice.read) {
      return;
    }
    set({ ...page, unread: page.unread - 1, items: page.items.map((item) => (item.id === notice.id ? { ...item, read: true } : item)) });
    // Sin señal no se detiene a nadie: el aviso abre igual y luego vuelve a salir sin leer.
    api.post<{ unread: number }>("/me/notices/read", { ids: [notice.id] }).then(({ unread }) => tellBell(unread), () => {});
  };
  const readAll = useAction(() => api.post<{ unread: number }>("/me/notices/read"), {
    onDone: ({ unread }) => {
      if (page) {
        set({ ...page, unread, items: page.items.map((item) => ({ ...item, read: true })) });
      }
      tellBell(unread);
    }
  });

  const asked = anuncio ? page?.items.find((notice) => announcementOf(notice) === anuncio) : undefined;
  // Quien llega desde el aviso del teléfono no lo tocó en la lista, pero también ya lo está leyendo.
  useEffect(() => {
    if (asked) {
      markRead(asked);
    }
  }, [asked?.id, asked?.read]);

  const unread = page?.unread ?? 0;
  return (
    <Page>
      <div className={styles.head}>
        <PageHeader
          title="Avisos"
          lead={page && page.total > 0 ? <span role="status">{unread > 0 ? plural(unread, "sin leer", "sin leer") : "Todos leídos"}</span> : null}
          actions={
            unread > 0 ? (
              <Button icon={CheckCheck} busy={readAll.busy} onClick={() => void readAll.run()}>
                Marcar todos como leídos
              </Button>
            ) : null
          }
        />
        <IconButton boxed icon={Settings2} label="Elegir cuáles suenan" href="/perfil" />
      </div>
      <Silent />
      <Loaded of={notices} empty={({ total }) => total === 0 && <Nothing me={me} />} loading={<Bones rows={6} height={88} />}>
        {(data) => (
          <>
            <Refreshing on={String(data.page) !== shownPage}>
              <div className={styles.days}>
                {byDay(data.items).map(([day, items]) => (
                  <section key={day} className={styles.day} aria-labelledby={`dia-${day}`}>
                    <h2 id={`dia-${day}`}>{dayTitle(items[0]!.date)}</h2>
                    <Card flush>
                      <ul className={styles.list}>
                        {items.map((notice) => (
                          <li key={notice.id} className={cx(!notice.read && styles.unread)}>
                            <Row
                              notice={notice}
                              page={shownPage}
                              onOpen={() => {
                                openedHere.current = announcementOf(notice) !== null;
                                markRead(notice);
                              }}
                            />
                          </li>
                        ))}
                      </ul>
                    </Card>
                  </section>
                ))}
              </div>
            </Refreshing>
            {data.total > data.pageSize || data.page > 1 ? (
              <Pager of={data} onPage={(next) => setQuery({ page: String(next) })} noun={["aviso", "avisos"]} />
            ) : null}
          </>
        )}
      </Loaded>
      {anuncio ? (
        <Announcement
          id={anuncio}
          notice={asked}
          onClose={() => {
            // Abierto desde la lista, cerrar es lo mismo que el botón de atrás del teléfono.
            if (openedHere.current) {
              openedHere.current = false;
              history.back();
            } else {
              setQuery({ anuncio: "", page: shownPage });
            }
          }}
        />
      ) : null}
    </Page>
  );
}

function Row({ notice, page, onOpen }: { notice: Notice; page: string; onOpen: () => void }) {
  const { kind, title, body, date, read } = notice;
  const announcement = announcementOf(notice);
  // El anuncio se abre encima, sin moverse de la página en la que va.
  const href = announcement ? `/avisos?${new URLSearchParams({ ...(page === "1" ? {} : { page }), anuncio: announcement })}` : notice.href;
  const inside = (
    <>
      <IconTile icon={ICONS[kind]} tone={read ? "neutral" : "red"} />
      <span className={styles.text}>
        <strong>{title}</strong>
        {body ? <span className={cx(announcement !== null && styles.excerpt)}>{body}</span> : null}
      </span>
      <span className={styles.when}>
        <time dateTime={date}>{timeText(date)}</time>
        {read ? null : <b>Sin leer</b>}
      </span>
      {href ? <ChevronRight aria-hidden /> : null}
    </>
  );
  return href ? (
    <Link href={href} keepScroll={announcement !== null} className={styles.row} onClick={onOpen}>
      {inside}
    </Link>
  ) : (
    <div className={styles.row}>{inside}</div>
  );
}

function byDay(items: Notice[]): Array<[string, Notice[]]> {
  const days = new Map<string, Notice[]>();
  for (const item of items) {
    const key = dayKey(item.date);
    days.set(key, [...(days.get(key) ?? []), item]);
  }
  return [...days];
}

function dayTitle(date: string): string {
  const days = daysUntil(date);
  if (days === 0 || days === -1) {
    return days === 0 ? "Hoy" : "Ayer";
  }
  return dayKey(date).slice(0, 4) === dayKey(new Date()).slice(0, 4) ? dateWeekday(date) : dateLong(date);
}

/** Si aquí no suenan pero se puede arreglar, lo dice y da el botón. */
function Silent() {
  const state = usePush();
  const here = useHere();
  const enable = useEnablePush();
  if (state !== "off" && state !== "blocked" && state !== "install") {
    return null;
  }
  return (
    <div className={styles.silent}>
      <BellOff aria-hidden />
      <p>Los avisos no suenan en {here}.</p>
      {state === "off" ? (
        <Button size="sm" busy={enable.busy} onClick={() => void enable.run()}>
          Encender
        </Button>
      ) : (
        <Button size="sm" href="/perfil">
          Ver por qué
        </Button>
      )}
    </div>
  );
}

function Nothing({ me }: { me: Me }) {
  return (
    <Empty icon={Bell} title="Todavía no tienes avisos">
      {me.learns ? "Aquí te decimos cuando te toca un curso, se acerca una fecha, tienes refuerzo o recibes una constancia." : null}
      {isStaff(me)
        ? `${me.learns ? " También" : "Aquí te decimos"} cuando un colaborador acredita, reprueba o se pasa de su fecha, y cuando un curso espera revisión.`
        : null}
    </Empty>
  );
}
