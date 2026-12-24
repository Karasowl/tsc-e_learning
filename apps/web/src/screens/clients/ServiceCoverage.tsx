"use client";

import { useState } from "react";
import { CircleCheck, LifeBuoy, SearchX, UserPlus } from "lucide-react";
import type { CoveragePerson, PersonOption, ServiceDetail } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { listText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useQuery } from "@/lib/router";
import { Button, DataTable, Empty, Loaded, PersonLine, Pill, Refreshing, Row, SearchField, Soft, Stack, StepsMeter } from "@/ui";
import { ContactButtons } from "./pieces";
import { phoneLinks } from "./words";

/** Los que manda la API de una vez. */
const MAX = 50;
/** Los que se ven de entrada: con los más listos casi siempre basta. */
const FIRST = 10;

/** Cuando falta alguien: quién más puede cubrir, qué tan listo está y su teléfono a la mano. */
export function ServiceCoverage({ service, onAdd }: { service: ServiceDetail; onAdd: ((person: PersonOption) => void) | null }) {
  const [query, setQuery] = useQuery({ cubre: "" });
  const roomy = useMedia("(min-width: 1024px)");
  const [all, setAll] = useState(false);
  const people = useApi<CoveragePerson[]>(`/services/${service.id}/coverage`, { search: query.cubre }, { keep: true });
  return (
    <Stack>
      <Soft>¿Faltó alguien? Primero sale quien ya tiene más de lo que pide este lugar. Llámale para ver si puede.</Soft>
      <SearchField label="Buscar quién puede cubrir" placeholder="Nombre o número" value={query.cubre} onChange={(cubre) => setQuery({ cubre })} />
      <Loaded
        of={people}
        empty={(rows) =>
          rows.length === 0 &&
          (query.cubre ? (
            <Empty icon={SearchX} title={`Nadie coincide con "${query.cubre}"`} action={<Button onClick={() => setQuery({ cubre: "" })}>Ver a todos</Button>}>
              Quien ya trabaja en este servicio no sale en esta lista.
            </Empty>
          ) : (
            <Empty icon={LifeBuoy} title="No hay nadie más que pueda cubrir">
              Aquí salen los colaboradores que trabajan en otros servicios o que están sin servicio.
            </Empty>
          ))
        }
      >
        {(rows) => (
          <Refreshing on={people.refreshing}>
            <Stack gap={3}>
              <DataTable
                label="Quién puede cubrir"
                rows={all ? rows : rows.slice(0, FIRST)}
                rowKey={(person) => person.id}
                columns={[
                  {
                    key: "person",
                    title: "Persona",
                    main: true,
                    cell: (person) => (
                      <PersonLine
                        person={person}
                        detail={
                          <>
                            {[person.jobTitle, person.serviceName ? `Hoy en ${person.serviceName}` : "Sin servicio"].filter(Boolean).join(" · ")}
                            <br />
                            {person.phone ? phoneLinks(person.phone).text : "Sin teléfono"}
                          </>
                        }
                      />
                    )
                  },
                  { key: "ready", title: "De lo que se pide aquí", full: true, cell: (person) => <HowReady person={person} /> }
                ]}
                actions={(person) => (
                  <ContactButtons plain icons={roomy} name={person.name} phone={person.phone}>
                    {onAdd ? (
                      <Button icon={UserPlus} aria-label={`Agregar a ${person.name} a este servicio`} onClick={() => onAdd(person)}>
                        Agregar
                      </Button>
                    ) : null}
                  </ContactButtons>
                )}
              />
              {!all && rows.length > FIRST ? (
                <Row>
                  <Button onClick={() => setAll(true)}>{`Ver a ${plural(rows.length - FIRST, "persona más", "personas más")}`}</Button>
                </Row>
              ) : rows.length >= MAX ? (
                <Soft>{`Salen los ${MAX} más listos. Busca por nombre para ver a alguien más.`}</Soft>
              ) : null}
            </Stack>
          </Refreshing>
        )}
      </Loaded>
    </Stack>
  );
}

function HowReady({ person: { accredited, required, missing } }: { person: CoveragePerson }) {
  if (required === 0) {
    return <Soft>Este lugar no pide cursos</Soft>;
  }
  if (missing.length === 0) {
    return (
      <Pill tone="ok" icon={CircleCheck}>
        Tiene todo
      </Pill>
    );
  }
  if (accredited === 0) {
    return <Soft>{required === 1 ? "No tiene el curso que se pide" : `No tiene ninguno de los ${required} cursos`}</Soft>;
  }
  return (
    <Stack gap={1}>
      <StepsMeter done={accredited} total={required} tone="warn" label="Cursos que ya tiene de los que se piden aquí" />
      <span>{`Tiene ${accredited} de ${required}`}</span>
      <Soft small>{`Le falta ${listText(
        missing.map((course) => course.title),
        4
      )}`}</Soft>
    </Stack>
  );
}
