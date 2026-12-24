"use client";

/** Una capacitación en sitio: antes, la lista de invitados. Ese día, pasar lista y cerrarla. Después, quién asistió. */
import { useEffect, useState } from "react";
import { Ban, CalendarClock, CalendarPlus, ListChecks, TriangleAlert, UsersRound } from "lucide-react";
import type { SessionDetail } from "@/lib/contract";
import { useApi, warm } from "@/lib/data";
import { useNow } from "@/lib/hooks";
import { sessionPath } from "@/lib/roll-call";
import { useParams, useTitle } from "@/lib/router";
import { seesProgress, useMe } from "@/lib/session";
import { placeText } from "@/parts/rows";
import { Button, Callout, cx, Loaded, Page, PageHeader, Pill, SessionPill, Stack } from "@/ui";
import { closerOf, useAttendance } from "./attendance";
import { CloseDialog } from "./CloseDialog";
import { Evidence } from "./Evidence";
import { LateDialog } from "./LateDialog";
import styles from "./operations.module.css";
import { Refused } from "./Refused";
import { RollCall } from "./RollCall";
import { RollDock } from "./RollDock";
import { SessionFacts } from "./SessionFacts";
import { SessionPeople } from "./SessionPeople";
import { dayName, hoursText, momentOf, onDay, type SessionMoment } from "./words";

const BACK = { href: "/gestion/sesiones", label: "Capacitación en sitio" };

export default function Session() {
  const { id } = useParams<"id">();
  // Dos personas pueden pasar lista a la vez: cada minuto se ve lo que marcó la otra.
  const session = useApi<SessionDetail>(sessionPath(id), undefined, { every: 60_000 });
  useTitle(session.data?.title ?? "Capacitación en sitio");
  return (
    <Page>
      {session.data ? <Header session={session.data} /> : <PageHeader title="Capacitación en sitio" back={BACK} />}
      <Loaded of={session}>{(detail) => <Body key={id} session={detail} />}</Loaded>
    </Page>
  );
}

function Header({ session }: { session: SessionDetail }) {
  const { title, startsAt, status, service } = session;
  const moment = momentOf(session, useNow(60_000));
  return (
    <PageHeader
      title={title}
      back={BACK}
      badge={
        moment === "TODAY" ? (
          <Pill tone="info" icon={CalendarClock}>
            Es hoy
          </Pill>
        ) : moment === "LATE" ? (
          <Pill tone="warn" icon={TriangleAlert}>
            Falta cerrar
          </Pill>
        ) : (
          <SessionPill of={status} />
        )
      }
      lead={[`${dayName(startsAt)}, ${hoursText(session)}`, service?.name, placeText(session)].filter(Boolean).join(" · ")}
    />
  );
}

function Body({ session }: { session: SessionDetail }) {
  const { status, canManage, service } = session;
  const moment = momentOf(session, useNow(60_000));
  const [open, setOpen] = useState<"late" | "close" | null>(null);
  const [fixing, setFixing] = useState(false);
  const rolling = canManage && (moment === "TODAY" || moment === "LATE" || (moment === "DONE" && fixing));
  const rows = useAttendance(session, rolling);

  // Para agregar a quien llegue aunque para entonces ya no haya señal.
  const serviceId = service?.id;
  useEffect(() => {
    if (rolling) {
      void warm("/people/options?limit=60");
      if (serviceId) {
        void warm(`/people/options?limit=60&serviceId=${serviceId}`);
      }
    }
  }, [rolling, serviceId]);

  return (
    <Stack gap={5}>
      <Notice session={session} moment={moment} fixing={fixing} onFix={() => setFixing(true)} />
      {/* La cerraron o la cancelaron mientras aquí se marcaba sin señal. */}
      {rolling ? null : <Refused session={session} />}
      {/* Antes de ese día lo que se busca son los datos. Después, la gente. */}
      <div className={cx(styles.sheet, moment === "COMING" && styles.sideFirst)}>
        <div className={styles.main}>
          {rolling ? <RollCall session={session} rows={rows} onAdd={() => setOpen("late")} /> : <SessionPeople session={session} rows={rows} />}
        </div>
        <div className={styles.side}>
          <Stack gap={4}>
            <SessionFacts session={session} people={rows.length} />
            {moment === "COMING" ? null : <Evidence session={session} />}
          </Stack>
        </div>
      </div>
      {rolling ? (
        <RollDock
          session={session}
          rows={rows}
          onClose={() => setOpen("close")}
          onDone={() => {
            setFixing(false);
            window.scrollTo(0, 0);
          }}
        />
      ) : null}
      {open === "late" ? <LateDialog session={session} rows={rows} onClose={() => setOpen(null)} /> : null}
      {open === "close" && status === "SCHEDULED" ? (
        <CloseDialog
          session={session}
          rows={rows}
          onClose={() => setOpen(null)}
          onClosed={() => {
            setOpen(null);
            window.scrollTo(0, 0);
          }}
        />
      ) : null}
    </Stack>
  );
}

/** Qué toca hacer, o en qué quedó. */
function Notice({ session, moment, fixing, onFix }: { session: SessionDetail; moment: SessionMoment; fixing: boolean; onFix: () => void }) {
  const { startsAt, canManage, course, service, instructor, people, attended } = session;
  const me = useMe();
  const closer = closerOf(session, me);
  const day = onDay(startsAt);
  const filters = new URLSearchParams({ ...(course ? { courseId: course.id } : {}), ...(service ? { serviceId: service.id } : {}) });
  switch (moment) {
    case "TODAY":
      return null;
    case "COMING":
      return canManage ? (
        <Callout title={`Podrás pasar lista ${day}`}>
          Se puede desde aquí, aunque ese día no haya buena señal.{closer ? ` La cierra ${closer.name}, que es quien la imparte.` : ""}
        </Callout>
      ) : null;
    case "LATE":
      return (
        <Callout tone="warn" title={`Fue ${day} y falta cerrarla`}>
          {canManage && !closer
            ? "Pasa lista y ciérrala. Mientras no se cierre, no le cuenta a nadie."
            : `Mientras no se cierre, no le cuenta a nadie. ${instructor ? `Le toca a ${instructor.name}.` : "Nadie quedó a cargo de darla."}`}
        </Callout>
      );
    case "CANCELLED":
      return (
        <Callout
          icon={Ban}
          title="Esta capacitación se canceló"
          action={
            canManage ? (
              <Button size="sm" icon={CalendarPlus} href={`/gestion/sesiones/nueva?${filters}`}>
                Programar otra
              </Button>
            ) : null
          }
        >
          No le cuenta a nadie.
        </Callout>
      );
    case "DONE":
      return fixing ? (
        <Callout tone="warn" title="Estás corrigiendo una capacitación ya cerrada">
          {course
            ? "Cada cambio cuenta de inmediato. A quien marques que asistió se le registra la capacitación, y a quien marques que faltó se le quita."
            : "Cada cambio queda de inmediato en el expediente de la persona."}
        </Callout>
      ) : (
        <Callout
          tone="ok"
          title={`${attended === 1 ? "Asistió" : "Asistieron"} ${attended} de ${people}`}
          action={
            <>
              {course && attended > 0 && seesProgress(me) ? (
                <Button size="sm" icon={UsersRound} href={`/gestion/asignaciones?${filters}`}>
                  Ver cómo van en el curso
                </Button>
              ) : null}
              {canManage && !closer ? (
                <Button size="sm" icon={ListChecks} onClick={onFix}>
                  Corregir la lista
                </Button>
              ) : null}
            </>
          }
        >
          {course ? `Ya les cuenta para ${course.title}.` : "Quedó en el expediente de cada quien."}
          {canManage && closer ? ` Si la lista tiene un error, lo corrige ${closer.name}.` : ""}
        </Callout>
      );
  }
}
