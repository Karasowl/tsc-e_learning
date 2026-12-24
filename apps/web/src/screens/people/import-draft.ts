/**
 * La lista de altas mientras se arma. Los renglones siempre salen de aquí: cambiar una columna
 * no pierde lo que ya se corrigió a mano.
 */
import type { ImportResult, ImportRow, ServiceRow } from "@/lib/contract";
import { sameName, toRows, type Columns, type Known, type Table } from "./import-reader";

export type Draft = {
  table: Table;
  columns: Columns;
  /** Los servicios y puestos que hay, más lo que se vaya aclarando: "Nevado 2" es "Planta Nevado". */
  known: Known;
  /** Corregidos a mano, por su lugar en la lista original. */
  edits: ReadonlyMap<number, ImportRow>;
  removed: ReadonlySet<number>;
  createServices: boolean;
};
type Line = { at: number; cells: ImportRow };
/** Un renglón y lo que la API dice que va a pasar con él. */
export type Reviewed = Line & ImportResult["rows"][number];
export type Work = { draft: Draft; rows: Reviewed[] };

/** Cada renglón con su resultado: la API los regresa en el mismo orden. */
export const withResult = (lines: Line[], { rows }: ImportResult): Reviewed[] =>
  lines.flatMap(({ at, cells }, index) => rows.slice(index, index + 1).map((row) => ({ ...row, at, cells })));

export function linesOf({ table, columns, known, edits, removed }: Draft): Line[] {
  return toRows(table, columns).flatMap((row, at) => {
    if (removed.has(at)) {
      return [];
    }
    const { service = "", position = "", ...rest } = edits.get(at) ?? row;
    const place = known.services.get(sameName(service)) ?? service;
    const job = known.positions.get(sameName(position)) ?? position;
    return [{ at, cells: { ...rest, ...(place ? { service: place } : {}), ...(job ? { position: job } : {}) } }];
  });
}

/** Con su cliente, como lo escribe la API: dos clientes pueden tener un servicio que se llama igual. */
export const serviceLabel = ({ name, client }: ServiceRow) => (client ? `${name} (${client.name})` : name);

/** Para leerlo: si el cliente se llama igual que su servicio, no se dice dos veces. */
export const shortLabel = (label: string) => label.replace(/^(.+) \(\1\)$/, "$1");

/** Los servicios que se podrían llamar así: con su nombre solo o con el de su cliente. */
export const servicesNamed = (services: ServiceRow[], text: string) =>
  services.filter((service) => [service.name, serviceLabel(service)].some((name) => sameName(name) === sameName(text)));

export function knownNames(services: ServiceRow[], positions: string[]): Known {
  const clear = services.flatMap((service) => {
    const label = serviceLabel(service);
    // El nombre solo no basta si hay dos que se llaman así: eso lo aclara la persona.
    return (servicesNamed(services, service.name).length === 1 ? [service.name, label] : [label]).map((name) => [sameName(name), label] as const);
  });
  return { services: new Map(clear), positions: new Map(positions.map((name) => [sameName(name), name])) };
}

/** Un servicio de la lista que no se sabe cuál es: no existe, o hay varios que se llaman así. */
export type UnknownService = { name: string; people: number; repeated: boolean };

export function unknownServices(rows: Reviewed[], services: ServiceRow[]): UnknownService[] {
  const written = new Map<string, { name: string; people: number }>();
  for (const { service: name } of rows.map((row) => row.cells)) {
    if (name) {
      written.set(sameName(name), { name, people: (written.get(sameName(name))?.people ?? 0) + 1 });
    }
  }
  return [...written.values()].flatMap((item) => {
    const matches = servicesNamed(services, item.name).length;
    return matches === 1 ? [] : [{ ...item, repeated: matches > 1 }];
  });
}
