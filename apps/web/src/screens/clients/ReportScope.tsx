"use client";

/** De quién es el reporte, de qué fechas y qué cuenta. */
import { MapPin } from "lucide-react";
import useSWR from "swr";
import { api, type ApiProblem } from "@/lib/api";
import type { CourseRef, ServiceDetail, ServiceRow } from "@/lib/contract";
import { fromDayField, toDayField } from "@/lib/format";
import type { Form } from "@/lib/form";
import { Bones, Button, Card, Chips, DateField, Grid, Problem, Section, SelectField, Soft, Stack, Switch } from "@/ui";
import { clientChoices, isActive, periodKey, periodOf, serviceChoices, type Draft, type Place, type WHERE } from "./report-draft";
import { PERIODS, periodLabel } from "./words";

type Where = typeof WHERE;

export function ReportScope({
  services,
  place,
  where,
  onWhere,
  form,
  fields
}: {
  services: ServiceRow[];
  place: Place;
  where: Where;
  onWhere: (patch: Partial<Where>) => void;
  form: Form<Draft>;
  /** Qué corregir en cada campo. */
  fields: Record<string, string>;
}) {
  const { courses, options } = form.values;
  const key = periodKey(where);
  const period = periodOf(where);
  const single = place.services.length === 1 ? place.service : undefined;
  /** Los cursos que se habían escogido son del lugar anterior. */
  const move = (clientId: string, serviceId: string) => {
    onWhere({ clientId, serviceId });
    form.set({ courses: null });
  };
  const upsideDown = where.hasta < where.desde ? "Tiene que ir después de la primera." : undefined;
  return (
    <Section title="De quién y de cuándo" icon={MapPin}>
      <Card>
        <Stack gap={5}>
          <SelectField
            label="Cliente"
            empty="Escoge un cliente"
            value={place.client}
            onChange={(clientId) => move(clientId, "")}
            options={clientChoices(services)}
            error={fields.clientId}
            {...(single && single.name !== single.client?.name ? { hint: `Su servicio: ${single.name}` } : {})}
          />
          {place.services.length > 1 ? (
            <SelectField
              label="Servicio"
              empty={place.whole ? "Todos sus servicios activos" : "Escoge un servicio"}
              value={place.service?.id ?? ""}
              onChange={(serviceId) => move(place.client, serviceId)}
              options={serviceChoices(place)}
            />
          ) : null}
          <Stack>
            <Chips
              label="Periodo"
              single
              value={[key]}
              options={PERIODS}
              onChange={([next = "anterior"]) =>
                onWhere(
                  next === "otro" && period
                    ? { periodo: next, desde: toDayField(period.from), hasta: toDayField(period.to) }
                    : { periodo: next, desde: "", hasta: "" }
                )
              }
              {...(period ? { hint: periodLabel(period.from, period.to) } : {})}
            />
            {key === "otro" ? (
              <Grid min={150} gap={3}>
                <DateField
                  label="Desde"
                  value={fromDayField(where.desde)}
                  onChange={(iso) => onWhere({ desde: toDayField(iso) })}
                  max={new Date().toISOString()}
                  error={unfinished(where.desde) ?? fields.from}
                />
                <DateField
                  label="Hasta"
                  edge="end"
                  value={fromDayField(where.hasta, "end")}
                  onChange={(iso) => onWhere({ hasta: toDayField(iso) })}
                  error={unfinished(where.hasta) ?? upsideDown ?? fields.to}
                />
              </Grid>
            ) : null}
          </Stack>
          <Stack gap={1}>
            <Switch
              label="Solo quienes trabajan ahí hoy"
              hint="Deja fuera a quien ya salió del servicio."
              checked={options.activeOnly}
              onChange={(activeOnly) => form.set({ options: { ...options, activeOnly } })}
            />
            <Switch
              label="Solo algunos cursos"
              hint={place.name ? "Escoge de cuáles hablar. El reporte dice que no son todos." : "Escoge primero de quién es el reporte."}
              checked={courses !== null}
              disabled={!place.name}
              onChange={(on) => form.set({ courses: on ? [] : null })}
            />
            {courses && place.name ? <Courses place={place} value={courses} onChange={(next) => form.set({ courses: next })} /> : null}
          </Stack>
        </Stack>
      </Card>
    </Section>
  );
}

/** Vacía o con el año a medias, como 0026. */
const unfinished = (day: string) => (day < "2000" ? "Pon el día, el mes y el año." : undefined);

/** Los que piden esos servicios: de otro curso el reporte no tendría nada que contar. */
function Courses({ place, value, onChange }: { place: Place; value: string[]; onChange: (value: string[]) => void }) {
  const ids = (place.service ? [place.service] : place.services.filter(isActive)).map((service) => service.id);
  const { data, error, isValidating, mutate } = useSWR<CourseRef[], ApiProblem>(`/cursos-de ${ids.join(" ")}`, async () => {
    const services = await Promise.all(ids.map((id) => api.get<ServiceDetail>(`/services/${id}`)));
    const asked = services.flatMap((service) => service.courses.map((row) => row.course)).filter((course) => course.status === "PUBLISHED");
    return [...new Map(asked.map((course) => [course.id, course])).values()].sort((a, b) => a.title.localeCompare(b.title, "es"));
  });
  if (!data) {
    return error ? (
      <Problem
        of={error}
        action={
          <Button size="sm" busy={isValidating} onClick={() => void mutate()}>
            Reintentar
          </Button>
        }
      />
    ) : (
      <Bones rows={1} height={44} />
    );
  }
  return data.length === 0 ? (
    <Soft>Todavía no se le pide ningún curso publicado.</Soft>
  ) : (
    <Chips
      label="¿Cuáles?"
      hint={value.length === 0 ? "Toca los que sí van. Mientras no escojas ninguno, van todos." : "Toca otra vez para quitarlo."}
      value={value}
      onChange={onChange}
      options={data.map((course) => ({ value: course.id, label: course.title }))}
    />
  );
}
