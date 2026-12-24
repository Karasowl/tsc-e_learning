"use client";

/** Expediente, servicio y sesiones: dónde ha trabajado y a qué capacitaciones en sitio ha ido. */
import { CircleCheck, MapPin, Presentation, UserX } from "lucide-react";
import type { PersonFile } from "@/lib/contract";
import { dateShort, firstName, timeText } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { isAdmin, useMe } from "@/lib/session";
import { DayTile } from "@/parts/rows";
import { Button, Card, Empty, IconTile, List, ListItem, Pill, Section, Stack } from "@/ui";

export function PersonServices({ file: { person, services, sessions }, onMove }: { file: PersonFile; onMove: (() => void) | null }) {
  const me = useMe();
  const now = useNow(60_000);
  return (
    <Stack gap={6}>
      <Section
        title="Servicios"
        action={
          onMove && services.length > 0 ? (
            <Button size="sm" icon={MapPin} onClick={onMove}>
              {person.service ? "Cambiar de servicio" : "Asignarle un servicio"}
            </Button>
          ) : null
        }
      >
        {services.length > 0 ? (
          <Card flush>
            <List label="Servicios donde ha estado">
              {services.map((item) => (
                <ListItem
                  key={item.id}
                  start={<IconTile icon={MapPin} tone={item.endedAt ? "neutral" : "red"} />}
                  title={item.service.name}
                  detail={
                    <>
                      {[item.position, item.service.clientName !== item.service.name && item.service.clientName].filter(Boolean).join(" · ")}
                      <br />
                      {item.endedAt ? `Del ${dateShort(item.startedAt)} al ${dateShort(item.endedAt)}` : `Desde el ${dateShort(item.startedAt)}`}
                    </>
                  }
                  status={item.endedAt ? null : <Pill tone="info">Actual</Pill>}
                  href={`/gestion/servicios/${item.service.id}`}
                />
              ))}
            </List>
          </Card>
        ) : (
          <Empty
            icon={MapPin}
            title={`${firstName(person.name)} no tiene servicio`}
            action={
              onMove ? (
                <Button icon={MapPin} onClick={onMove}>
                  Asignarle un servicio
                </Button>
              ) : null
            }
          >
            Con él le llegan solos los cursos y las consignas de ese lugar.
          </Empty>
        )}
      </Section>
      <Section title="Capacitación en sitio">
        {sessions.length > 0 ? (
          <Card flush>
            <List label="Sesiones a las que se le citó">
              {sessions.map((session) => (
                <ListItem
                  key={session.id}
                  start={<DayTile date={session.startsAt} off={session.attended !== null || Date.parse(session.startsAt) < now} />}
                  title={session.title}
                  detail={
                    <>
                      {[timeText(session.startsAt), session.instructorName].filter(Boolean).join(" · ")}
                      {session.practiceOk === null ? null : (
                        <>
                          <br />
                          {session.practiceOk ? "Hizo bien la práctica" : "Le falta repetir la práctica"}
                        </>
                      )}
                      {session.notes ? (
                        <>
                          <br />
                          {session.notes}
                        </>
                      ) : null}
                    </>
                  }
                  status={<Attendance of={session} now={now} />}
                  // Un instructor puede no ver las sesiones de otro.
                  href={isAdmin(me) ? `/gestion/sesiones/${session.id}` : null}
                />
              ))}
            </List>
          </Card>
        ) : (
          <Empty icon={Presentation} title="Todavía no se le cita a ninguna sesión">
            Aquí quedan las capacitaciones en sitio a las que asista, con su práctica y sus notas.
          </Empty>
        )}
      </Section>
    </Stack>
  );
}

function Attendance({ of: { attended, startsAt }, now }: { of: PersonFile["sessions"][number]; now: number }) {
  if (attended === null) {
    return <Pill>{Date.parse(startsAt) > now ? "Está citado" : "Falta pasar lista"}</Pill>;
  }
  return attended ? (
    <Pill tone="ok" icon={CircleCheck}>
      Asistió
    </Pill>
  ) : (
    <Pill tone="bad" icon={UserX}>
      Faltó
    </Pill>
  );
}
