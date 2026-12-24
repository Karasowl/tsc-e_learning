/** Lo que se escoge al preparar un reporte, y cómo se vuelve lo que pide la API. */
import { withQuery } from "@/lib/api";
import type { ClientReportDetail, ClientReportInput, ClientReportOptions, IsoDate, ServiceRow } from "@/lib/contract";
import { fromDayField, toDayField } from "@/lib/format";
import { PERIODS, periodDates, reportTitle, type PeriodKey } from "./words";

export const NEW_REPORT = "/gestion/reportes/clientes/nuevo";

/** De quién y de cuándo va en la dirección: así se llega con todo escogido desde un cliente o un servicio. */
export const WHERE = { clientId: "", serviceId: "", periodo: "anterior", desde: "", hasta: "", base: "" };
type Where = typeof WHERE;

export type Draft = {
  title: string;
  intro: string;
  plan: string;
  /** De cuáles habla. Null o ninguno: de todos los que piden sus servicios. */
  courses: string[] | null;
  options: ClientReportOptions;
};

/** Calificaciones, seguimiento y nombres solo salen si alguien los enciende. */
const USUAL: ClientReportOptions = {
  summary: true,
  courses: true,
  people: true,
  certificates: true,
  topics: true,
  sessions: true,
  activeOnly: true,
  scores: false,
  pending: false,
  pendingNames: false
};
export const BLANK: Draft = { title: "", intro: "", plan: "", courses: null, options: USUAL };

// ---------------------------------------------------------------------------
// De quién
// ---------------------------------------------------------------------------

/** Los servicios que no tienen cliente se escogen uno por uno. */
export const LOOSE = "sin-cliente";
const ownerOf = (service: ServiceRow) => service.client?.id ?? LOOSE;
export const isActive = (service: ServiceRow) => service.status === "ACTIVE";
const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "es");

export type Place = {
  client: string;
  service: ServiceRow | undefined;
  /** Entre cuáles se puede escoger. */
  services: ServiceRow[];
  /** Se puede hacer de todos juntos: solo abarca los activos de un cliente. */
  whole: boolean;
  /** Cómo se llama lo escogido. Null mientras falte escoger. */
  name: string | null;
};

export function placeOf(all: ServiceRow[], { clientId, serviceId }: Pick<Where, "clientId" | "serviceId">): Place {
  const asked = all.find((service) => service.id === serviceId);
  const client = asked ? ownerOf(asked) : clientId;
  const services = all.filter((service) => ownerOf(service) === client);
  // Con un solo servicio no hay nada que escoger.
  const service = asked ?? (services.length === 1 ? services[0] : undefined);
  const whole = client !== LOOSE && services.some(isActive);
  const name = service?.name ?? (whole ? services[0]?.client?.name : undefined) ?? null;
  return { client: services.length > 0 ? client : "", service, services, whole, name };
}

/** Los clientes salen de sus servicios: uno sin servicios no tiene nada que contar. */
export function clientChoices(all: ServiceRow[]): Array<{ value: string; label: string }> {
  const clients = new Map(all.flatMap((service) => (service.client ? [[service.client.id, service.client.name] as const] : [])));
  const live = new Set(all.filter(isActive).map(ownerOf));
  const named = [...clients].map(([value, name]) => ({ value, label: live.has(value) ? name : `${name}, archivado` })).sort(byLabel);
  return all.some((service) => !service.client) ? [...named, { value: LOOSE, label: "Servicios sin cliente" }] : named;
}

export const serviceChoices = ({ services }: Place) =>
  services.map((service) => ({ value: service.id, label: isActive(service) ? service.name : `${service.name}, archivado` })).sort(byLabel);

// ---------------------------------------------------------------------------
// De cuándo
// ---------------------------------------------------------------------------

export type Period = { from: IsoDate; to: IsoDate };

export const periodKey = ({ periodo }: Pick<Where, "periodo">): PeriodKey => PERIODS.find((item) => item.value === periodo)?.value ?? "anterior";

/** Null si faltan las fechas o están al revés. A medio escribir, el año va en 0002 y todavía no cuenta. */
export function periodOf(where: Pick<Where, "periodo" | "desde" | "hasta">): Period | null {
  const key = periodKey(where);
  if (key !== "otro") {
    return periodDates(key);
  }
  const [from, to] = [fromDayField(where.desde, "start"), fromDayField(where.hasta, "end")];
  return from && to && where.desde >= "2000" && from <= to ? { from, to } : null;
}

// ---------------------------------------------------------------------------
// Lo que se manda
// ---------------------------------------------------------------------------

/** Los folios y los nombres salen junto a la lista de personas. Sin ella no van, y así se manda. */
const settled = (options: ClientReportOptions): ClientReportOptions => ({
  ...options,
  certificates: options.certificates && options.people,
  pendingNames: options.pendingNames && options.pending && options.people
});

export function toInput(draft: Draft, place: Place, period: Period | null): ClientReportInput | null {
  if (!period || !place.name) {
    return null;
  }
  return {
    ...period,
    clientId: place.client === LOOSE ? null : place.client,
    serviceId: place.service?.id ?? null,
    courseIds: draft.courses ?? [],
    title: draft.title.trim() || reportTitle(period.from, period.to, place.name),
    intro: draft.intro.trim() || null,
    plan: draft.plan.trim() || null,
    options: settled(draft.options)
  };
}

// ---------------------------------------------------------------------------
// Hacer otro a partir de uno guardado
// ---------------------------------------------------------------------------

export function copyUrl({ id, input }: ClientReportDetail): string {
  const days = (period: Period) => ({ desde: toDayField(period.from), hasta: toDayField(period.to) });
  const { desde, hasta } = days(input);
  const usual = PERIODS.find(({ value }) => {
    const same = value === "otro" ? null : days(periodDates(value));
    return same?.desde === desde && same.hasta === hasta;
  });
  return withQuery(NEW_REPORT, {
    base: id,
    clientId: input.clientId,
    serviceId: input.serviceId,
    ...(usual ? { periodo: usual.value } : { periodo: "otro", desde, hasta })
  });
}

/** Un título que se puso solo se vuelve a poner solo, con el periodo nuevo. */
export function draftFrom({ input, clientName, serviceName }: ClientReportDetail): Draft {
  const automatic = reportTitle(input.from, input.to, serviceName ?? clientName ?? "");
  return {
    title: input.title === automatic ? "" : input.title,
    intro: input.intro ?? "",
    plan: input.plan ?? "",
    courses: input.courseIds?.length ? input.courseIds : null,
    options: input.options
  };
}
