"use client";

/** Quiénes van o quiénes fueron, cuando ya no se está pasando lista. */
import { Check, CalendarPlus, X } from "lucide-react";
import type { SessionDetail } from "@/lib/contract";
import { dateBrief } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { Avatar, Button, Card, Empty, List, ListItem, Pill, Section, Stack, TRAINING } from "@/ui";
import type { Attendance } from "./attendance";
import styles from "./operations.module.css";
import { together } from "./words";

/** "Sin empezar, tiene hasta el 22 ene". Vacío si la capacitación no es de un curso. */
function trainingText({ training }: Attendance, session: SessionDetail): string | null {
  if (!session.course) {
    return null;
  }
  if (!training) {
    return "No tiene el curso";
  }
  const { status, dueAt } = training;
  const { label } = TRAINING[status];
  if (dueAt === null || status === "COMPLETED" || status === "EXPIRED" || status === "SUSPENDED") {
    return label;
  }
  return `${label}, ${status === "OVERDUE" ? "venció" : "tiene hasta"} el ${together(dateBrief(dueAt))}`;
}

export function SessionPeople({ session, rows }: { session: SessionDetail; rows: Attendance[] }) {
  const me = useMe();
  const { status, course, service } = session;
  if (rows.length === 0) {
    return (
      <Section title="Invitados">
        <Empty title="No hay nadie en la lista">{status === "SCHEDULED" ? "Invita a la gente desde Cambiar datos, o agrégala ese día conforme llegue." : null}</Empty>
      </Section>
    );
  }
  if (status !== "DONE") {
    return (
      <Section title="Invitados" count={rows.length}>
        <People label="Invitados" rows={rows} session={session} />
      </Section>
    );
  }
  const present = rows.filter((row) => row.attended);
  const absent = rows.filter((row) => !row.attended);
  const again = new URLSearchParams({ ...(course ? { courseId: course.id } : {}), ...(service ? { serviceId: service.id } : {}) });
  return (
    <Stack gap={6}>
      {present.length > 0 ? (
        <Section title="Asistieron" count={present.length}>
          <People label="Asistieron" rows={present} session={session} />
        </Section>
      ) : null}
      {absent.length > 0 ? (
        <Section
          title="Faltaron"
          count={absent.length}
          action={
            can(me, "TRAINING_RELEASE") ? (
              <Button size="sm" icon={CalendarPlus} href={`/gestion/sesiones/nueva?${again}`}>
                Programarles otra
              </Button>
            ) : null
          }
        >
          <People label="Faltaron" rows={absent} session={session} />
        </Section>
      ) : null}
    </Stack>
  );
}

function People({ label, rows, session }: { label: string; rows: Attendance[]; session: SessionDetail }) {
  return (
    <Card flush>
      <List label={label}>
        {rows.map((row) => {
          const { person, attended, practiceOk, notes } = row;
          return (
            <ListItem
              key={person.id}
              start={<Avatar person={person} size={40} />}
              title={person.name}
              detail={
                <>
                  {[person.employeeCode, trainingText(row, session)].filter(Boolean).join(" · ")}
                  {notes ? <span className={styles.written}>{notes}</span> : null}
                </>
              }
              status={
                practiceOk !== null ? (
                  <Pill tone={practiceOk ? "ok" : "warn"} icon={practiceOk ? Check : X}>
                    {practiceOk ? "Aprobó la práctica" : "No aprobó la práctica"}
                  </Pill>
                ) : session.status !== "DONE" && attended !== null ? (
                  <Pill tone={attended ? "ok" : "bad"} icon={attended ? Check : X}>
                    {attended ? "Asistió" : "Faltó"}
                  </Pill>
                ) : null
              }
            />
          );
        })}
      </List>
    </Card>
  );
}
