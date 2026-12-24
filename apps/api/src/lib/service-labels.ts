/**
 * Servicios escritos a mano. En la plataforma anterior el servicio era un texto libre en cada
 * persona: aquí se juntan esos textos y se convierten en servicios de verdad, con su gente.
 */
import { getPrisma } from "@tsc-capacita/db";
import type { ServiceLabel } from "../contract.js";
import { takeTurn } from "./batches.js";
import { activeCollaborators } from "./collaborators.js";
import { badRequest } from "./http.js";
import { transaction } from "./notify.js";
import { normalizeText } from "./search.js";
import { joinService } from "./service-people.js";
import { assertClientActive, assertServiceNameFree } from "./service-records.js";
import { serviceRef, serviceSelect } from "./views.js";

type Group = { label: string; userIds: string[] };

/** La forma en que más se escribió. Si empatan, la que lleva acentos. */
function usualSpelling(spellings: Map<string, number>): string {
  const [first] = [...spellings].sort(([a, timesA], [b, timesB]) => timesB - timesA || b.localeCompare(a, "es"));
  return first![0];
}

/** Gente sin servicio activo, junta por el nombre que trae escrito. No importan acentos, mayúsculas ni espacios de más. */
async function labelGroups(): Promise<Map<string, Group>> {
  const people = await getPrisma().user.findMany({
    where: {
      ...activeCollaborators,
      serviceLabel: { not: null },
      serviceAssignments: { none: { endedAt: null, service: { status: "ACTIVE" } } }
    },
    select: { id: true, serviceLabel: true }
  });
  const groups = new Map<string, { spellings: Map<string, number>; userIds: string[] }>();
  for (const person of people) {
    const written = (person.serviceLabel ?? "").replace(/\s+/g, " ").trim();
    const key = normalizeText(written);
    if (!key) {
      continue;
    }
    const group = groups.get(key) ?? { spellings: new Map<string, number>(), userIds: [] };
    group.spellings.set(written, (group.spellings.get(written) ?? 0) + 1);
    group.userIds.push(person.id);
    groups.set(key, group);
  }
  return new Map([...groups].map(([key, { spellings, userIds }]) => [key, { label: usualSpelling(spellings), userIds }]));
}

export async function serviceLabels(): Promise<ServiceLabel[]> {
  const [groups, services] = await Promise.all([
    labelGroups(),
    getPrisma().service.findMany({ where: { status: "ACTIVE" }, select: serviceSelect })
  ]);
  return [...groups]
    .sort(([, a], [, b]) => b.userIds.length - a.userIds.length || a.label.localeCompare(b.label, "es"))
    .map(([key, group]) => {
      const same = services.filter((service) => normalizeText(service.name) === key);
      return {
        label: group.label,
        people: group.userIds.length,
        // Con dos del mismo nombre no se adivina: que lo elija quien sabe.
        suggestion: same.length === 1 ? serviceRef(same[0]!) : null
      };
    });
}

type LabelChoice = { label: string; serviceId?: string | null; clientId?: string | null };
type LinkedLabel = { serviceId: string; name: string; created: boolean; label: string; people: string[] };

/**
 * Crea o liga el servicio de cada texto y mete ahí a su gente. Un texto que ya no trae a nadie
 * se salta, y por eso repetir la petición no crea nada.
 */
export async function linkLabels(input: { labels: LabelChoice[]; actorId: string; now: Date }): Promise<LinkedLabel[]> {
  const groups = await labelGroups();
  const chosen = new Map(input.labels.map((item) => [normalizeText(item.label), item]));
  const pending = [...chosen].flatMap(([key, choice]) => {
    const group = groups.get(key);
    return group ? [{ key, choice, group }] : [];
  });

  const targets = await transaction(async (tx) => {
    await takeTurn(tx);
    const services = await tx.service.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true, clientId: true } });
    const result: Array<LinkedLabel> = [];
    for (const { key, choice, group } of pending) {
      const same = choice.serviceId
        ? services.filter((service) => service.id === choice.serviceId)
        : services.filter((service) => normalizeText(service.name) === key && (!choice.clientId || service.clientId === choice.clientId));
      if (choice.serviceId && same.length === 0) {
        throw badRequest(`El servicio que elegiste para ${group.label} ya no está activo. Elige otro.`);
      }
      if (same.length > 1) {
        throw badRequest(`Hay varios servicios que se llaman ${group.label}. Elige a cuál va esa gente.`);
      }
      let service = same[0];
      if (!service) {
        const clientId = choice.clientId ?? null;
        await assertClientActive(tx, clientId);
        await assertServiceNameFree(tx, { name: group.label, clientId });
        service = await tx.service.create({ data: { name: group.label, clientId }, select: { id: true, name: true, clientId: true } });
        services.push(service);
      }
      result.push({ serviceId: service.id, name: service.name, created: same.length === 0, label: group.label, people: group.userIds });
    }
    return result;
  });

  for (const target of targets) {
    const { joined } = await joinService({
      serviceId: target.serviceId,
      userIds: target.people,
      position: null,
      move: false,
      actorId: input.actorId,
      now: input.now
    });
    target.people = joined;
  }
  return targets;
}
