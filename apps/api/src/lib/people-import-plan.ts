/**
 * Revisión de un archivo de colaboradores: qué pasa con cada renglón y qué habría que guardar.
 * No cambia nada. La usan igual la prueba y el guardado, así que las dos dicen lo mismo.
 */
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { ImportResult } from "../contract.js";
import { can, isAdmin, type AuthContext } from "./auth.js";
import { changesText } from "./changes.js";
import { dayField } from "./day-input.js";
import { HttpError, badRequest, errorFields, optionalText, type ErrorFields } from "./http.js";
import {
  IDENTITY_FIELDS,
  IDENTITY_LABEL,
  assertCanEnter,
  crossed,
  crossedFields,
  emailField,
  employeeCodeField,
  holdersOf,
  holds,
  phoneField,
  takenMessage,
  visibleIds,
  type Holder,
  type Identity,
  type IdentityField
} from "./identity.js";
import type { Db } from "./notify.js";
import { nameField, NOT_YOURS, rolesOf, whyNotManage } from "./people.js";
import { LABEL, openAssignments, personChanges, planMove, serviceText } from "./person-changes.js";
import { managedPersonScope, personScope } from "./scope.js";
import { normalizeText } from "./search.js";
import { listText, normalizePhone } from "./text.js";

const MAX_ROWS = 500;

/** Lo que trae cada renglón se revisa aparte, para que uno mal escrito no detenga a los demás. */
export const importInput = z
  .object({ rows: z.array(z.record(z.string(), z.unknown())), dryRun: z.boolean(), createServices: z.boolean() })
  .refine(({ rows }) => rows.length > 0, "El archivo no trae a nadie.")
  .refine(({ rows }) => rows.length <= MAX_ROWS, `Sube ${MAX_ROWS} renglones como máximo. Si son más, divide el archivo.`);
export type ImportInput = z.output<typeof importInput>;

const rowSchema = z.object({
  name: nameField,
  employeeCode: employeeCodeField,
  phone: phoneField,
  email: emailField,
  service: optionalText(120).transform((value) => value?.replace(/\s+/g, " ")),
  position: optionalText(80),
  hiredAt: dayField
});
type Cells = z.output<typeof rowSchema>;
const COLUMN: Record<string, string> = { ...LABEL, position: "Puesto" };

const identityOf = (cells: Cells): Identity => ({
  email: cells.email ?? null,
  phone: cells.phone ?? null,
  employeeCode: cells.employeeCode ?? null
});

export type PlannedRow = Omit<ImportResult["rows"][number], "access"> & {
  /** A quién se le hace su enlace. Solo a las personas nuevas. */
  recipient: (Identity & { displayName: string }) | null;
};
type NewService = { id: string; name: string; client: null };

/** Todo lo que hay que guardar, junto por tipo para hacerlo en pocas consultas. */
export type Plan = {
  rows: PlannedRow[];
  services: NewService[];
  created: Array<Prisma.UserCreateManyInput & { id: string }>;
  updated: Array<{ id: string; data: Prisma.UserUncheckedUpdateInput; contact: boolean }>;
  closed: string[];
  repositioned: Array<{ id: string; position: string | null }>;
  joined: Array<{ userId: string; serviceId: string; position: string | null }>;
  /** Cambiaron de servicio o de puesto, y con eso los cursos que les tocan. */
  moved: Set<string>;
};

const personSelect = {
  id: true,
  displayName: true,
  email: true,
  phone: true,
  employeeCode: true,
  jobTitle: true,
  hiredAt: true,
  status: true,
  permissions: true,
  permissionsSetAt: true,
  jobProfile: { select: { id: true, name: true } },
  roles: { select: { role: true } }
} satisfies Prisma.UserSelect;

/** Lo que ya está en la plataforma y tiene que ver con el archivo. Se lee una sola vez. */
async function readExisting(client: Db, auth: AuthContext, rows: Cells[]) {
  const identities = rows.map(identityOf);
  const holders = await holdersOf(client, [...identities, ...identities.map(crossed)]);
  const ids = holders.map((holder) => holder.id);
  const [people, visible, managed, services, profiles, everyone] = await Promise.all([
    client.user.findMany({
      where: { id: { in: ids } },
      select: { ...personSelect, serviceAssignments: openAssignments(auth) }
    }),
    visibleIds(client, auth, ids),
    client.user.findMany({ where: { AND: [{ id: { in: ids } }, managedPersonScope(auth)] }, select: { id: true } }),
    client.service.findMany({
      select: {
        id: true,
        name: true,
        status: true,
        client: { select: { name: true } },
        managers: { where: { userId: auth.userId }, select: { id: true } }
      }
    }),
    client.jobProfile.findMany({ where: { active: true }, select: { id: true, name: true } }),
    client.user.findMany({ where: personScope(auth), select: { displayName: true } })
  ]);

  const byIdentity = new Map<string, Holder>();
  for (const holder of holders) {
    for (const field of IDENTITY_FIELDS) {
      const key = identityKey(field, holder[field]);
      if (key && !byIdentity.has(key)) {
        byIdentity.set(key, holder);
      }
    }
  }
  const byName = new Map<string, typeof services>();
  for (const service of services) {
    // Si dos clientes tienen un servicio con el mismo nombre, se distingue con el del cliente.
    for (const name of new Set([service.name, serviceText(service)].map(normalizeText))) {
      byName.set(name, [...(byName.get(name) ?? []), service]);
    }
  }
  return {
    holderOf: (field: IdentityField, value: string | null) => byIdentity.get(identityKey(field, value) ?? ""),
    people: new Map(people.map((person) => [person.id, person])),
    visible,
    managed: new Set(managed.map((person) => person.id)),
    servicesNamed: (name: string) => byName.get(normalizeText(name)) ?? [],
    profiles: new Map(profiles.map((profile) => [normalizeText(profile.name), profile])),
    names: new Map(everyone.map((person) => [normalizeText(person.displayName), person.displayName]))
  };
}

const identityKey = (field: IdentityField, value: string | null) => (value ? `${field}:${value.toLowerCase()}` : null);

/** El motivo de cada dato, y todos juntos para leerlos en la lista. */
const wrongFields = (fields: ErrorFields) => badRequest(Object.values(fields).join(" "), fields);

const PARTICLES = new Set(["de", "del", "la", "las", "los", "y"]);
const nameWords = (name: string) => normalizeText(name).split(" ").filter((word) => !PARTICLES.has(word));

/**
 * Un número mal copiado no puede renombrar a otra persona: tienen que coincidir dos palabras del
 * nombre. Si no coinciden todas, una es su primer nombre, porque dos hermanos llevan los mismos apellidos.
 */
function soundsLike(name: string, known: string): boolean {
  const [words, knownWords] = [nameWords(name), nameWords(known)];
  const shared = words.filter((word) => knownWords.includes(word));
  const shortest = Math.min(words.length, knownWords.length);
  return shared.length >= Math.min(2, shortest) && (shared.length >= shortest || shared.includes(knownWords[0] ?? ""));
}

export async function planImport(client: Db, auth: AuthContext, input: ImportInput): Promise<Plan> {
  const read = input.rows.map((row) => rowSchema.safeParse(row));
  const existing = await readExisting(client, auth, read.flatMap((row) => row.data ?? []));
  const plan: Plan = {
    rows: [],
    services: [],
    created: [],
    updated: [],
    closed: [],
    repositioned: [],
    joined: [],
    moved: new Set()
  };
  const newServices = new Map<string, NewService>();
  /** En qué renglón salió por primera vez cada dato y cada persona. */
  const seen = new Map<string, number>();

  function serviceNamed(name: string) {
    const wrong = (message: string) => badRequest(message, { service: message });
    const same = existing.servicesNamed(name);
    const active = same.filter((service) => service.status === "ACTIVE" && (isAdmin(auth) || service.managers.length > 0));
    if (active.length === 1) {
      return active[0]!;
    }
    if (active.length > 1) {
      throw wrong(`Hay varios servicios que se llaman ${name}. Escríbelo como ${listText(active.map(serviceText), 2)}.`);
    }
    if (!isAdmin(auth)) {
      throw wrong(`No eres responsable de un servicio que se llame ${name}.`);
    }
    if (same.length > 0) {
      throw wrong(`El servicio ${name} está archivado. Actívalo primero o escribe otro.`);
    }
    if (!can(auth, "CLIENTS_MANAGE")) {
      throw wrong(`No hay un servicio que se llame ${name}. Revisa el nombre o pide que lo den de alta.`);
    }
    if (!input.createServices) {
      throw wrong(`No hay un servicio que se llame ${name}. Revisa el nombre o escoge dar de alta los que falten.`);
    }
    const key = normalizeText(name);
    const service = newServices.get(key) ?? { id: randomUUID(), name, client: null };
    newServices.set(key, service);
    return service;
  }

  /** La persona de ese renglón, si ya tiene cuenta. Lanza si el renglón la confunde con otra. */
  function personOf(cells: Cells, identity: Identity) {
    const found = (["employeeCode", "email", "phone"] as const).flatMap((field) => {
      const holder = existing.holderOf(field, identity[field]);
      return holder ? [{ field, holder }] : [];
    });
    const [first] = found;
    if (!first) {
      return null;
    }
    const others = found.filter(({ holder }) => holder.id !== first.holder.id || !existing.visible.has(holder.id));
    if (others.length > 0) {
      throw wrongFields(Object.fromEntries(others.map(({ field, holder }) => [field, takenMessage(field, holder, existing.visible)])));
    }
    const person = existing.people.get(first.holder.id)!;
    if (!soundsLike(cells.name, person.displayName)) {
      const taken = takenMessage(first.field, first.holder, existing.visible);
      throw wrongFields({ [first.field]: `${taken} Si es la misma persona, corrige el nombre en su expediente.` });
    }
    const reason = whyNotManage(auth, { ...person, roles: rolesOf(person) }) ?? (existing.managed.has(person.id) ? null : NOT_YOURS);
    if (reason) {
      throw badRequest(reason);
    }
    if (person.status === "DISABLED") {
      throw badRequest(`La cuenta de ${person.displayName} está suspendida. Reactívala antes de cambiar sus datos.`);
    }
    return person;
  }

  /** En qué renglón venía antes. La primera vez lo apunta y regresa undefined. */
  function rowBefore(key: string, row: number): number | undefined {
    const before = seen.get(key);
    seen.set(key, before ?? row);
    return before;
  }

  function assertNewIdentity(row: number, identity: Identity) {
    const repeated = IDENTITY_FIELDS.flatMap((field) => {
      const key = identityKey(field, identity[field]);
      const before = key && rowBefore(key, row);
      return before ? [[field, `Ese ${IDENTITY_LABEL[field]} ya viene en el renglón ${before}.`]] : [];
    });
    if (repeated.length > 0) {
      throw wrongFields(Object.fromEntries(repeated));
    }
    // El número de empleado de una persona no puede ser el celular de otra: solo una podría entrar con él.
    for (const number of new Set([identity.phone, normalizePhone(identity.employeeCode)])) {
      const before = number && rowBefore(`número:${number}`, row);
      if (before) {
        const field = number === identity.phone ? "phone" : "employeeCode";
        throw wrongFields({ [field]: `Ese ${IDENTITY_LABEL[field]} ya viene en el renglón ${before} con otro dato.` });
      }
    }
  }

  function planRow(row: number, cells: Cells): Omit<PlannedRow, "row" | "name"> {
    const identity = identityOf(cells);
    assertCanEnter(identity);
    assertNewIdentity(row, identity);
    const person = personOf(cells, identity);
    const mixed = crossedFields(identity, existing.holderOf, { exceptId: person?.id, visible: existing.visible });
    if (Object.keys(mixed).length > 0) {
      throw wrongFields(mixed);
    }
    const twice = person && rowBefore(person.id, row);
    if (twice) {
      throw badRequest(`Esa persona ya viene en el renglón ${twice}.`);
    }

    const open = person?.serviceAssignments ?? [];
    const service = cells.service ? serviceNamed(cells.service) : undefined;
    const profile = existing.profiles.get(normalizeText(cells.position ?? ""));
    const position = profile?.name ?? cells.position ?? undefined;
    const place = service ?? open[0]?.service;
    const same = open.find((item) => item.service.id === place?.id)?.position;
    const move = planMove(auth, open, {
      service,
      position: position && normalizeText(position) === normalizeText(same ?? "") ? undefined : position
    });

    const id = person?.id ?? randomUUID();
    const before = person ?? { displayName: "", email: null, phone: null, employeeCode: null, jobTitle: null, hiredAt: null, jobProfile: null };
    const keep = (field: IdentityField) => (identity[field] && !holds(before, field, identity[field]) ? identity[field] : before[field]);
    const after = {
      // Un archivo en mayúsculas y sin acentos no le quita los acentos a quien ya los tiene.
      displayName: normalizeText(cells.name) === normalizeText(before.displayName) ? before.displayName : cells.name,
      email: keep("email"),
      phone: keep("phone"),
      employeeCode: keep("employeeCode"),
      hiredAt: cells.hiredAt ?? before.hiredAt,
      // Sin un puesto de la lista ni un servicio donde anotarlo, queda escrito en su ficha.
      jobTitle: position && !profile && !place ? position : before.jobTitle,
      jobProfile: profile ?? before.jobProfile
    };
    const { jobProfile, ...own } = after;
    const data = { ...own, jobProfileId: jobProfile?.id ?? null };
    const extra = service && newServices.has(normalizeText(service.name)) ? " El servicio también se da de alta." : "";

    plan.closed.push(...move.closed.map((item) => item.id));
    if (move.repositioned) {
      plan.repositioned.push({ id: move.repositioned.id, position: move.position });
    }
    if (move.joined) {
      plan.joined.push({ userId: id, serviceId: move.joined.id, position: move.position });
    }
    if (!person) {
      plan.created.push({ id, ...data, status: "INVITED", createdById: auth.userId });
      plan.moved.add(id);
      const where = service ? ` en ${serviceText(service)}` : "";
      // Su cuenta de antes puede tener solo el correo y el archivo solo el celular.
      const namesake = existing.names.get(normalizeText(cells.name));
      const twin = rowBefore(`nombre:${normalizeText(cells.name)}`, row);
      const warning = namesake
        ? `Ya hay una cuenta a nombre de ${namesake}. Si es la misma persona, agrega al renglón el correo, celular o número con el que está registrada.`
        : twin
          ? `Ese nombre ya viene en el renglón ${twin}. Si es la misma persona, quita uno de los dos.`
          : null;
      const message = `Alta nueva${where}${position ? ` como ${position}` : ""}.${extra}`;
      return { result: "CREATED", message, fields: {}, warning, personId: id, recipient: after };
    }
    const changes = personChanges(before, after);
    if (changes.length > 0) {
      plan.updated.push({ id, data, contact: after.email !== before.email || after.phone !== before.phone });
    }
    if (move.changes.length > 0 || changes.some((change) => change.label === LABEL.jobProfile)) {
      plan.moved.add(id);
    }
    const message = changesText([...changes, ...move.changes]);
    return {
      result: message ? "UPDATED" : "SAME",
      message: message ? message + extra : "Ya estaba así. No cambia nada.",
      fields: {},
      warning: null,
      personId: id,
      recipient: null
    };
  }

  for (const [index, cells] of read.entries()) {
    const row = index + 1;
    const name = String(input.rows[index]!.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    const failed = (message: string, fields: ErrorFields = {}) =>
      plan.rows.push({ row, name, result: "FAILED", message, fields, warning: null, personId: null, recipient: null });
    if (!cells.success) {
      const fields = errorFields(cells.error);
      failed(Object.entries(fields).map(([field, message]) => `${COLUMN[field] ?? field}: ${message}`).join(" "), fields);
      continue;
    }
    try {
      plan.rows.push({ row, name, ...planRow(row, cells.data) });
    } catch (error) {
      if (!(error instanceof HttpError)) {
        throw error;
      }
      failed(error.message, error.fields);
    }
  }
  // Un servicio que solo venía en renglones con problemas no se da de alta.
  const used = new Set(plan.joined.map((item) => item.serviceId));
  plan.services = [...newServices.values()].filter((service) => used.has(service.id));
  return plan;
}
