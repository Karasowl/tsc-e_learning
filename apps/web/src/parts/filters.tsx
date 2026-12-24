"use client";

/**
 * Filtros por servicio, cliente, curso e instructor. Van dentro de `<Filters>` y guardan el
 * identificador, listo para la dirección de la pantalla.
 *
 *   <ServiceFilter value={query.serviceId} onChange={(serviceId) => setQuery({ serviceId })} />
 */
import type { CertificateService, CourseOption, PersonOption, ServiceRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { SelectField } from "@/ui";

type Props = { value: string; onChange: (id: string) => void };
const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "es");

/** Un servicio en una lista para escoger, con su cliente. Hay clientes que se llaman igual que su servicio. */
export const serviceOption = ({ id, name, client }: Pick<ServiceRow, "id" | "name"> & { client: { name: string } | null }) => ({ value: id, label: client && client.name !== name ? `${name}, ${client.name}` : name });

/** De dónde salen: los servicios que administra o, en Constancias, donde trabaja la gente de las que alcanza a ver. */
type From = "/services" | "/certificates/services";

/** Los que esta persona puede ver. Con `clientId`, solo los de ese cliente. */
export function ServiceFilter({ value, onChange, clientId, from = "/services" }: Props & { clientId?: string; from?: From }) {
  const { data = [] } = useApi<Array<ServiceRow | CertificateService>>(from);
  const options = data
    .filter((service) => !clientId || service.client?.id === clientId)
    .map(serviceOption)
    .sort(byName);
  return <SelectField hideLabel label="Servicio" empty="Todos los servicios" value={value} onChange={onChange} options={options} />;
}

/** Los clientes salen de sus servicios: así también los ve quien no administra clientes. */
export function ClientFilter({ value, onChange, from = "/services" }: Props & { from?: From }) {
  const { data = [] } = useApi<Array<ServiceRow | CertificateService>>(from);
  const clients = new Map(data.flatMap((service) => (service.client ? [[service.client.id, service.client.name] as const] : [])));
  const options = [...clients].map(([id, label]) => ({ value: id, label })).sort(byName);
  return <SelectField hideLabel label="Cliente" empty="Todos los clientes" value={value} onChange={onChange} options={options} />;
}

/** También los que imparte otra persona, si su gente los toma. */
export function CourseFilter({ value, onChange }: Props) {
  const { data = [] } = useApi<CourseOption[]>("/admin/courses/options", { give: 1 });
  const options = data.map((course) => ({ value: course.id, label: course.title })).sort(byName);
  return <SelectField hideLabel label="Curso" empty="Todos los cursos" value={value} onChange={onChange} options={options} />;
}

export function InstructorFilter({ value, onChange }: Props) {
  const { data = [] } = useApi<PersonOption[]>("/people/options", { role: "TEACHER", limit: 100 });
  const options = data.map((person) => ({ value: person.id, label: person.name })).sort(byName);
  return <SelectField hideLabel label="Instructor" empty="Cualquier instructor" value={value} onChange={onChange} options={options} />;
}
