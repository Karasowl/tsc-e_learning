"use client";

/** Servicios de la lista que no se reconocieron: decir cuál es cada uno, o darlos de alta. */
import { MapPinPlus } from "lucide-react";
import type { ServiceRow } from "@/lib/contract";
import { plural } from "@/lib/format";
import { can, isAdmin, useMe } from "@/lib/session";
import { Card, Section, SelectField, Soft, Stack, Strong, Switch } from "@/ui";
import { serviceLabel, servicesNamed, shortLabel, type Draft, type UnknownService } from "./import-draft";
import { sameName } from "./import-reader";
import styles from "./import.module.css";

export function ImportServices({
  unknown,
  services,
  draft,
  busy,
  onChange
}: {
  unknown: UnknownService[];
  services: ServiceRow[];
  draft: Draft;
  busy: boolean;
  onChange: (draft: Draft) => void;
}) {
  const me = useMe();
  const one = unknown.length === 1;
  const missing = unknown.some((service) => !service.repeated);
  return (
    <Section
      icon={MapPinPlus}
      title={one ? "Un servicio no se reconoce" : `${unknown.length} servicios no se reconocen`}
      lead={`${isAdmin(me) ? "" : one ? "No está a tu cargo. " : "No están a tu cargo. "}${one ? "Dinos cuál es." : "Dinos cuál es cada uno."}`}
    >
      <Card>
        <Stack gap={4}>
          <ul className={styles.columns}>
            {unknown.map(({ name, people, repeated }) => (
              <li key={name}>
                <div>
                  <strong>{name}</strong>
                  <small>
                    {plural(people, "persona", "personas")}
                    {repeated ? ". Hay varios que se llaman así." : ""}
                  </small>
                </div>
                <SelectField
                  hideLabel
                  label={`Cuál servicio es ${name}`}
                  empty={draft.createServices && !repeated ? "Se da de alta" : "Escoge cuál es"}
                  value=""
                  disabled={busy}
                  options={(repeated ? servicesNamed(services, name) : services).map(serviceLabel).map((label) => ({ value: label, label: shortLabel(label) }))}
                  onChange={(service) =>
                    onChange({ ...draft, known: { ...draft.known, services: new Map(draft.known.services).set(sameName(name), service) } })
                  }
                />
              </li>
            ))}
          </ul>
          {missing && can(me, "CLIENTS_MANAGE") ? (
            <Switch
              label={one ? "Es nuevo, darlo de alta" : "Dar de alta los que falten"}
              hint={`${one ? "Se crea" : "Se crean"} con ese nombre. Su cliente y sus cursos los pones después en Servicios.`}
              checked={draft.createServices}
              disabled={busy}
              onChange={(createServices) => onChange({ ...draft, createServices })}
            />
          ) : missing ? (
            <Soft small>
              Si es un servicio nuevo, pide que lo den de alta. <Strong>Mientras, esas personas no se guardan.</Strong>
            </Soft>
          ) : null}
        </Stack>
      </Card>
    </Section>
  );
}
