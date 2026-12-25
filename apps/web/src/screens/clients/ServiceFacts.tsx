"use client";

import { CalendarPlus, MapPin, Pencil, Star, UserRoundPlus } from "lucide-react";
import type { ServiceDetail } from "@/lib/contract";
import { useNow } from "@/lib/hooks";
import { can, useMe } from "@/lib/session";
import { SessionItem } from "@/parts/rows";
import { Avatar, Button, Card, Empty, IconButton, List, ListItem, Pill, Section, Soft, Stack } from "@/ui";
import { mapsUrl } from "./words";
import styles from "./clients.module.css";

type Props = { service: ServiceDetail; onManagers: (() => void) | null; onEdit: (() => void) | null };

/** Lo que se consulta de un servicio sin ser la pregunta principal: próximas sesiones, quién lo lleva y dónde está. */
export function ServiceFacts({ service, onManagers, onEdit }: Props) {
  const me = useMe();
  const now = useNow(60_000);
  const plans = can(me, "TRAINING_RELEASE") && service.status === "ACTIVE";
  const next = service.sessions
    .filter((session) => session.status === "SCHEDULED" && Date.parse(session.startsAt) + (session.durationMin ?? 0) * 60_000 > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const { address, city, notes, managers } = service;
  const place = [address, city].filter(Boolean).join(", ");
  return (
    <Stack gap={6}>
      <Section
        title="Próximas sesiones"
        action={
          plans ? (
            <Button size="sm" icon={CalendarPlus} href={`/gestion/sesiones/nueva?serviceId=${service.id}`}>
              Programar
            </Button>
          ) : null
        }
      >
        <Card flush>
          {next.length > 0 ? (
            <List label="Próximas sesiones">
              {next.map((session) => (
                <SessionItem key={session.id} session={{ ...session, service: null }} href={`/gestion/sesiones/${session.id}`} />
              ))}
            </List>
          ) : (
            <Empty bare title="Ninguna programada">
              Aquí salen las capacitaciones en sitio que vienen.
            </Empty>
          )}
        </Card>
      </Section>
      <Section
        title="Responsables"
        action={
          onManagers && managers.length > 0 ? (
            <Button size="sm" variant="quiet" onClick={onManagers}>
              Cambiar
            </Button>
          ) : null
        }
      >
        <Card flush>
          {managers.length > 0 ? (
            <List label="Responsables">
              {managers.map((person, index) => (
                <ListItem
                  key={person.id}
                  start={<Avatar person={person} />}
                  title={person.name}
                  detail={person.jobTitle}
                  status={
                    index === 0 && managers.length > 1 ? (
                      <Pill tone="info" icon={Star}>
                        Recibe los refuerzos
                      </Pill>
                    ) : undefined
                  }
                />
              ))}
            </List>
          ) : (
            <Empty
              bare
              title="Nadie lo lleva todavía"
              action={
                onManagers ? (
                  <Button icon={UserRoundPlus} onClick={onManagers}>
                    Poner responsable
                  </Button>
                ) : null
              }
            >
              Le tocan los refuerzos de quien repruebe aquí.
            </Empty>
          )}
        </Card>
      </Section>
      {place || notes || onEdit ? (
        <Section title="Lugar y notas" action={onEdit ? <IconButton icon={Pencil} label="Editar datos del servicio" onClick={onEdit} /> : null}>
          <Card>
            <Stack>
              {place ? (
                <Stack gap={3}>
                  <p>{place}</p>
                  <Button icon={MapPin} href={mapsUrl(place)} target="_blank">
                    Ver en el mapa
                  </Button>
                </Stack>
              ) : null}
              {notes ? <p className={styles.notes}>{notes}</p> : null}
              {!place && !notes ? <Soft>Falta escribir la dirección.</Soft> : null}
            </Stack>
          </Card>
        </Section>
      ) : null}
    </Stack>
  );
}
