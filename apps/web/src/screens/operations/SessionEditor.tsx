"use client";

/** El formulario para programar una capacitación en sitio o cambiar una que ya está. */
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { PersonOption, PersonRef, ServiceRef, SessionDetail, SessionInput } from "@/lib/contract";
import { fill, refresh, useAction } from "@/lib/data";
import { useDirtyGuard, useForm } from "@/lib/form";
import { minutesText, plural } from "@/lib/format";
import { goBack, navigate } from "@/lib/router";
import { pendingMarks, sessionPath } from "@/lib/roll-call";
import { useMe } from "@/lib/session";
import {
  Button,
  Callout,
  Card,
  CoursePicker,
  DateTimeField,
  Grid,
  NumberField,
  PeoplePicker,
  Problem,
  Section,
  SelectField,
  Soft,
  Stack,
  TagsField,
  TextArea,
  TextField
} from "@/ui";
import { Invitees, useServicePeople } from "./Invitees";
import styles from "./operations.module.css";
import { asOption, missingIn, toSessionInput, type SessionDraft } from "./session-draft";
import { dayName, hoursText, serviceText } from "./words";

const DURATIONS = [30, 45, 60, 90, 120, 180, 240, 480];
const LIST = "/gestion/sesiones";

export function SessionEditor({ start, session, services }: { start: SessionDraft; session?: SessionDetail; services: ServiceRef[] }) {
  const me = useMe();
  const isNew = session === undefined;
  const [initial] = useState(start);
  const form = useForm(initial);
  const { values, set } = form;
  const [savedId, setSavedId] = useState<string | null>(null);
  const [missing, setMissing] = useState<Record<string, string>>({});
  const here = useServicePeople(values.serviceId, values.course?.id);
  const past = values.startsAt !== null && Date.parse(values.startsAt) < Date.now();

  // Las marcas que siguen en el teléfono también cuentan: esa gente ya no se puede quitar.
  const locked = new Set([
    ...(session?.attendances ?? []).filter((item) => item.attended !== null).map((item) => item.person.id),
    ...(session ? Object.keys(pendingMarks(session.id)) : [])
  ]);

  const save = useAction(
    (input: SessionInput) => (session ? api.put<SessionDetail>(sessionPath(session.id), input) : api.post<SessionDetail>("/sessions", input)),
    {
      inline: true,
      ok: (saved) => (session ? changedText(session, saved) : createdText(saved, me)),
      onDone: (saved) => {
        fill(sessionPath(saved.id), saved);
        refresh("/sessions?", "/services", "/dashboard", "/me/");
        setSavedId(saved.id);
      }
    }
  );
  // Ya guardada no hay nada que cuidar: se deja de preguntar y entonces se abre.
  useDirtyGuard(form.dirty && savedId === null);
  useEffect(() => {
    if (savedId && isNew) {
      void navigate(`${LIST}/${savedId}`, { replace: true });
    } else if (savedId) {
      goBack(`${LIST}/${savedId}`);
    }
  }, [savedId, isNew]);

  const submit = () => {
    const wrong = missingIn(values);
    setMissing(wrong);
    if (Object.keys(wrong).length > 0 || !values.startsAt) {
      return;
    }
    const input = toSessionInput(values, values.startsAt);
    if (!initial.startsAt || isNew) {
      void save.run(input);
      return;
    }
    // Solo lo que cambió: si alguien más movió otra cosa mientras tanto, no se pisa.
    const before = toSessionInput(initial, initial.startsAt);
    const changed = Object.entries(input).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key as keyof SessionInput]));
    void save.run({ ...Object.fromEntries(changed), title: input.title, startsAt: input.startsAt, userIds: input.userIds });
  };

  /** Quien la da sale de la lista de invitados, menos si ya se le pasó lista: eso lo resuelve quien la programa. */
  const giveTo = (instructor: PersonOption | null) =>
    set({ instructor, people: values.people.filter((person) => person.id !== instructor?.id || locked.has(person.id)) });

  /** Se va la gente del servicio anterior y se queda quien se invitó aparte. */
  const changeService = (serviceId: string) => {
    const before = new Set(here.people.map((person) => person.id));
    set({ serviceId, people: values.people.filter((person) => locked.has(person.id) || !before.has(person.id)) });
  };

  // Al corregir un campo se va su aviso.
  const errors: Record<string, string> = {
    ...save.fields,
    ...(missing.title && !values.course && !values.title.trim() ? { title: missing.title } : {}),
    ...(missing.startsAt && !values.startsAt ? { startsAt: missing.startsAt } : {})
  };
  const own = DURATIONS.includes(Number(values.duration)) || !values.duration ? [] : [Number(values.duration)];
  const durations = [...DURATIONS, ...own].sort((a, b) => a - b).map((minutes) => ({ value: String(minutes), label: minutesText(minutes) }));
  const people = values.people.length;
  const over = values.capacity !== null && people > values.capacity ? `Ya son ${people} invitados. Quita gente o sube el cupo.` : undefined;
  const repeated = save.problem?.code === "DUPLICATE";

  return (
    <>
      <div className={styles.form}>
        <Section title="Qué, cuándo y dónde">
          <Card>
            <Stack gap={5}>
              <CoursePicker
                give
                single
                optional
                label="Curso"
                hint="Al cerrarla, les cuenta a quienes asistan."
                value={values.course ? [values.course] : []}
                onChange={([course]) => set({ course: course ?? null })}
                error={errors.courseId}
              />
              <TextField
                label="Nombre de la capacitación"
                optional={values.course !== null}
                placeholder={values.course?.title ?? "Práctica de extintores"}
                maxLength={160}
                error={errors.title}
                {...form.field("title")}
              />
              <Grid min={240} gap={5}>
                <DateTimeField label="Fecha y hora" error={errors.startsAt} {...form.field("startsAt")} />
                <SelectField label="Duración" optional empty="Sin definir" options={durations} error={errors.durationMin} {...form.field("duration")} />
              </Grid>
              {past && isNew ? (
                <Callout tone="warn">Esa fecha ya pasó. Queda registrada sin avisarle a nadie y puedes pasar lista de una vez.</Callout>
              ) : null}
              {services.length > 0 ? (
                <SelectField
                  label="Servicio"
                  optional
                  empty="Sin servicio"
                  options={services.map((service) => ({ value: service.id, label: serviceText(service) }))}
                  value={values.serviceId}
                  onChange={changeService}
                  error={errors.serviceId}
                />
              ) : null}
              <TextField label="Lugar" optional placeholder="Sala de juntas, caseta 1, patio" maxLength={200} error={errors.place} {...form.field("place")} />
              <PeoplePicker
                single
                optional
                label="Quién la da"
                hint="Es quien la cierra, y su firma sale en las constancias de quienes asistan."
                query={{ role: "TEACHER" }}
                value={values.instructor ? [values.instructor] : []}
                onChange={([instructor]) => giveTo(instructor ?? null)}
                error={errors.instructorId}
              />
              {values.instructor ? null : (
                <Button size="sm" onClick={() => giveTo(asOption(me))}>
                  La doy yo
                </Button>
              )}
            </Stack>
          </Card>
        </Section>
        <Stack gap={6}>
          <Section title="A quiénes invitas" {...(people > 0 ? { count: people } : {})}>
            <Card>
              <Invitees
                value={values.people}
                onChange={(next) => set({ people: next })}
                course={values.course}
                instructor={values.instructor}
                here={here}
                locked={locked}
                error={errors.userIds}
              />
            </Card>
          </Section>
          <Section title="Más detalles">
            <Card>
              <Stack gap={5}>
                <TagsField
                  label="Temas"
                  optional
                  hint="Salen en la lista de asistencia."
                  placeholder="Uso del extintor"
                  max={30}
                  error={errors.topics}
                  {...form.field("topics")}
                />
                <Grid min={200} gap={5}>
                  <NumberField
                    label="Cupo"
                    optional
                    hint="Cuánta gente cabe."
                    min={1}
                    max={300}
                    suffix="personas"
                    error={over ?? errors.capacity}
                    {...form.field("capacity")}
                  />
                  <TextField
                    label="Liga para entrar"
                    optional
                    hint="Si es en línea."
                    type="url"
                    inputMode="url"
                    placeholder="https://"
                    maxLength={490}
                    error={errors.meetingUrl}
                    {...form.field("meetingUrl")}
                  />
                </Grid>
                <TextArea
                  label="Notas"
                  optional
                  hint="Las ve quien la da y quien la organiza, no los invitados."
                  rows={3}
                  maxLength={2000}
                  error={errors.notes}
                  {...form.field("notes")}
                />
              </Stack>
            </Card>
          </Section>
        </Stack>
      </div>
      <div className={styles.dock} role="region" aria-label="Guardar la capacitación" data-pinned>
        <Problem
          of={save.problem}
          action={
            repeated ? (
              <Button size="sm" href={LIST}>
                Ver las pendientes
              </Button>
            ) : null
          }
        />
        <div className={styles.finish}>
          <span className={styles.resume}>
            <Soft>
              {values.startsAt
                ? `${dayName(values.startsAt)}, ${hoursText({ startsAt: values.startsAt, durationMin: values.duration ? Number(values.duration) : null })}`
                : "Falta escoger el día y la hora."}
            </Soft>
          </span>
          <Button variant="primary" size="lg" busy={save.busy} disabled={!isNew && !form.dirty} onClick={submit}>
            {!isNew ? "Guardar cambios" : past ? "Registrar capacitación" : people > 0 ? `Programar con ${plural(people, "invitado", "invitados")}` : "Programar capacitación"}
          </Button>
        </div>
      </div>
    </>
  );
}

const isAhead = (session: SessionDetail) => Date.parse(session.startsAt) > Date.now();

/** A quien la programa no se le avisa: ya lo sabe. */
function createdText(saved: SessionDetail, me: Pick<PersonRef, "id">): string {
  const told = saved.attendances.filter((item) => item.person.id !== me.id).length;
  if (!isAhead(saved)) {
    return "Quedó registrada. Ahora pasa lista.";
  }
  return told > 0 ? `Quedó programada. Avisamos a ${plural(told, "invitado", "invitados")}.` : "Quedó programada.";
}

function changedText(before: SessionDetail, saved: SessionDetail): string {
  const moved = before.startsAt !== saved.startsAt || before.place !== saved.place || before.meetingUrl !== saved.meetingUrl;
  const listed = new Set(before.attendances.map((item) => item.person.id));
  const added = saved.attendances.filter((item) => !listed.has(item.person.id)).length;
  if (!isAhead(saved) || saved.people === 0 || (!moved && added === 0)) {
    return "Cambios guardados.";
  }
  return moved ? "Cambios guardados. Avisamos a los invitados." : `Cambios guardados. Avisamos a ${plural(added, "invitado nuevo", "invitados nuevos")}.`;
}
