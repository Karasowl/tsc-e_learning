"use client";

import { useState } from "react";
import { CircleCheck, CircleDashed, IdCard, MessageCircle, Pencil, Phone, SearchX, TriangleAlert, UserMinus, UserPlus, Users } from "lucide-react";
import { api } from "@/lib/api";
import type { ServiceDetail, ServicePerson } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { daysUntil, dueText, listText, normalize } from "@/lib/format";
import { useQuery } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { Button, confirmAction, cx, DataTable, Empty, Menu, PersonLine, Pill, Row, SearchField, Segments, Stack, TRAINING, type Look } from "@/ui";
import { PositionDialog } from "./ServiceDialogs";
import { phoneLinks } from "./words";
import styles from "./clients.module.css";

const NOBODY_ASKED: Look = { label: "Sin asignar", tone: "neutral", icon: CircleDashed };
/** De ahí en adelante se dice cuántos más son. Todos están en su expediente. */
const MISSING_SHOWN = 6;
/** Con poca gente, buscar y filtrar estorba más de lo que ayuda. */
const MANY = 8;
/** En un servicio de cien personas salen primero estas, que son las más urgentes. */
const FIRST = 20;

/** Su puesto en este lugar. Si no tiene uno, el que dice su expediente. */
const jobOf = (person: ServicePerson) => person.position ?? person.jobTitle ?? "";

/** Su turno en la lista: a quien se le pasó un plazo, quien reprobó, a quien le falta algo y quien ya está listo. */
const turn = ({ ready, missing }: ServicePerson) => {
  const has = (tone: Look["tone"]) => missing.some(({ status }) => status !== null && TRAINING[status].tone === tone);
  return ready ? 3 : has("bad") ? 0 : has("warn") ? 1 : 2;
};

type Props = {
  service: ServiceDetail;
  editable: boolean;
  onAdd: (() => void) | null;
  onSaved: (service: ServiceDetail) => void;
};

/** Quién trabaja aquí y qué le falta a cada quien. Primero lo urgente. */
export function ServicePeople({ service, editable, onAdd, onSaved }: Props) {
  const me = useMe();
  const [query, setQuery] = useQuery({ ver: "", persona: "" });
  const [moving, setMoving] = useState<ServicePerson | null>(null);
  const [all, setAll] = useState(false);
  const remove = useAction((person: ServicePerson) => api.delete<ServiceDetail>(`/services/${service.id}/people/${person.id}`), { onDone: onSaved });

  if (service.peopleList.length === 0) {
    return (
      <Empty
        icon={Users}
        title="Todavía no trabaja nadie aquí"
        action={
          onAdd ? (
            <Button variant="primary" icon={UserPlus} onClick={onAdd}>
              Agregar personas
            </Button>
          ) : null
        }
      >
        {onAdd
          ? "Al agregarlas se les asignan los cursos que pide este lugar."
          : "Cuando alguien entre, aquí vas a ver qué le falta para estar listo."}
      </Empty>
    );
  }

  const waiting = service.peopleList.filter((person) => !person.ready).length;
  const people = service.peopleList
    .filter((person) => (query.ver === "falta" ? !person.ready : query.ver === "listos" ? person.ready : true))
    .filter((person) => normalize(`${person.name} ${person.employeeCode ?? ""} ${jobOf(person)}`).includes(normalize(query.persona)))
    .sort((a, b) => turn(a) - turn(b) || a.name.localeCompare(b.name, "es"));
  const shown = all ? people : people.slice(0, FIRST);

  const leave = async (person: ServicePerson) => {
    const pending = person.missing.filter((item) => item.status !== null).map((item) => item.course.title);
    const body = `Se le dejan de pedir los cursos de este lugar.${
      pending.length > 0 ? ` Lo que tiene pendiente queda en pausa: ${listText(pending, 5)}.` : ""
    } Lo que ya acreditó se conserva.`;
    if (await confirmAction({ title: `¿Quitar a ${person.name} de ${service.name}?`, body, confirm: "Quitar del servicio", danger: true })) {
      void remove.run(person);
    }
  };
  const profile = (person: ServicePerson) => (can(me, "PEOPLE_VIEW") ? `/gestion/personas/${person.id}` : null);
  return (
    <Stack>
      {service.peopleList.length > MANY ? (
        <Row>
          <Segments
            label="Ver"
            value={query.ver === "falta" || query.ver === "listos" ? query.ver : "todos"}
            onChange={(ver) => setQuery({ ver: ver === "todos" ? "" : ver })}
            items={[
              { key: "todos", label: "Todos" },
              { key: "falta", label: `Les falta (${waiting})` },
              { key: "listos", label: `Listos (${service.people - waiting})` }
            ]}
          />
          <SearchField
            label="Buscar en este servicio"
            placeholder="Buscar persona"
            value={query.persona}
            onChange={(persona) => setQuery({ persona })}
          />
        </Row>
      ) : null}
      {people.length === 0 ? (
        <Empty
          icon={query.ver === "falta" && !query.persona ? CircleCheck : SearchX}
          title={
            query.persona
              ? `Nadie coincide con "${query.persona}"`
              : query.ver === "falta"
                ? "Aquí ya están listos todos"
                : "Todavía no hay nadie listo"
          }
          action={<Button onClick={() => setQuery({ ver: "", persona: "" })}>Ver a todos</Button>}
        />
      ) : (
        <div className={styles.tall}>
          <DataTable
            label={`Personas de ${service.name}`}
            rows={shown}
            rowKey={(person) => person.id}
            href={profile}
            columns={[
              {
                key: "person",
                title: "Persona",
                main: true,
                cell: (person) => <PersonLine person={person} detail={[jobOf(person), person.employeeCode].filter(Boolean).join(" · ")} />
              },
              {
                key: "missing",
                title: "Cómo va",
                full: true,
                bare: true,
                cell: (person) => (
                  <>
                    <ReadyPill person={person} />
                    {person.missing.length > 0 ? <Missing person={person} /> : null}
                  </>
                )
              }
            ]}
            menu={(person) => {
              const phone = person.phone ? phoneLinks(person.phone) : null;
              const file = profile(person);
              return (
                <Menu
                  label={`Acciones de ${person.name}`}
                  items={[
                    phone && { label: "Llamar", hint: phone.text, icon: Phone, href: phone.call },
                    phone?.whatsapp ? { label: "Escribir por WhatsApp", icon: MessageCircle, href: phone.whatsapp } : null,
                    file ? { label: "Ver su expediente", icon: IdCard, href: file } : null,
                    editable && "line",
                    editable && { label: "Cambiar puesto", icon: Pencil, onSelect: () => setMoving(person) },
                    editable && { label: "Quitar del servicio", icon: UserMinus, danger: true, onSelect: () => void leave(person) }
                  ]}
                />
              );
            }}
          />
        </div>
      )}
      {people.length > shown.length ? <Button onClick={() => setAll(true)}>Ver a las {people.length} personas</Button> : null}
      {moving ? <PositionDialog service={service} person={moving} onClose={() => setMoving(null)} onSaved={onSaved} /> : null}
    </Stack>
  );
}

function ReadyPill({ person }: { person: ServicePerson }) {
  if (person.ready) {
    return (
      <Pill tone="ok" icon={CircleCheck}>
        Listo
      </Pill>
    );
  }
  return person.required === 0 ? (
    <Pill icon={CircleDashed}>Sin cursos que pedirle</Pill>
  ) : (
    <Pill tone="warn" icon={TriangleAlert}>
      {person.missing.length === 1 ? "Le falta 1 curso" : `Le faltan ${person.missing.length} cursos`}
    </Pill>
  );
}

/** Cada curso que falta, en qué va y cuándo se vence. */
function Missing({ person }: { person: ServicePerson }) {
  const rest = person.missing.length - MISSING_SHOWN;
  return (
    <ul className={styles.missing}>
      {person.missing.slice(0, MISSING_SHOWN).map(({ course, status, dueAt }) => {
        const { label, tone, icon: Icon } = status ? TRAINING[status] : NOBODY_ASKED;
        return (
          <li key={course.id}>
            <Icon aria-hidden className={cx(tone !== "neutral" && styles[tone])} />
            <span>
              {course.title}
              <small>{[label, dueAt ? dueText(daysUntil(dueAt), dueAt) : null].filter(Boolean).join(" · ")}</small>
            </span>
          </li>
        );
      })}
      {rest > 0 ? <li className={styles.more}>{`y ${rest} más en su expediente`}</li> : null}
    </ul>
  );
}
