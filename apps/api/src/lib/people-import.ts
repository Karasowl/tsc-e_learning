/** Alta por archivo: se revisan todos los renglones y se guardan de una vez los que sí se pueden. */
import { getPrisma } from "@tsc-capacita/db";
import type { ImportResult } from "../contract.js";
import { accessLink, createLinks, expireLinks, LINK_LIFETIME, type NewLink } from "./access-links.js";
import { applyAssignments, requiredCourses, syncPeople } from "./assignments.js";
import type { AuthContext } from "./auth.js";
import { takeTurn } from "./batches.js";
import { lockIdentities } from "./identity.js";
import { transaction, type Db } from "./notify.js";
import { planImport, type ImportInput, type Plan, type PlannedRow } from "./people-import-plan.js";

export async function importPeople(
  auth: AuthContext,
  input: ImportInput,
  now: Date
): Promise<{ result: ImportResult; changedIds: string[]; newServices: string[] }> {
  if (input.dryRun) {
    const { rows } = await planImport(getPrisma(), auth, input);
    return { result: toResult(rows.map((row) => (row.result === "CREATED" ? { ...row, personId: null } : row))), changedIds: [], newServices: [] };
  }
  const { plan, links } = await transaction(async (tx) => {
    await takeTurn(tx);
    await lockIdentities(tx);
    const checked = await planImport(tx, auth, input);
    return { plan: checked, links: await savePlan(tx, checked, auth, now) };
  });
  return {
    result: toResult(plan.rows, links),
    changedIds: [...new Set([...plan.created.map((person) => person.id), ...plan.updated.map((person) => person.id), ...plan.moved])],
    newServices: plan.services.map((service) => service.name)
  };
}

function toResult(rows: PlannedRow[], links = new Map<string, NewLink>()): ImportResult {
  const count = (result: PlannedRow["result"]) => rows.filter((row) => row.result === result).length;
  return {
    created: count("CREATED"),
    updated: count("UPDATED"),
    same: count("SAME"),
    failed: count("FAILED"),
    rows: rows.map(({ recipient, ...row }) => {
      const link = row.personId ? links.get(row.personId) : undefined;
      return { ...row, access: recipient && link ? accessLink(recipient, link, false) : null };
    })
  };
}

/** Regresa el enlace de cada persona nueva. */
async function savePlan(tx: Db, plan: Plan, auth: AuthContext, now: Date): Promise<Map<string, NewLink>> {
  const created = plan.created.map((person) => person.id);
  await tx.service.createMany({ data: plan.services.map(({ id, name }) => ({ id, name })) });
  await tx.user.createMany({ data: plan.created });
  await tx.userRole.createMany({ data: created.map((userId) => ({ userId, role: "STUDENT" as const })) });
  for (const { id, data } of plan.updated) {
    await tx.user.update({ where: { id }, data });
  }
  await expireLinks(tx, plan.updated.filter((person) => person.contact).map((person) => person.id), now);
  await tx.serviceAssignment.updateMany({ where: { id: { in: plan.closed } }, data: { endedAt: now } });
  for (const { id, position } of plan.repositioned) {
    await tx.serviceAssignment.update({ where: { id }, data: { position } });
  }
  await tx.serviceAssignment.createMany({
    data: plan.joined.map((item) => ({ ...item, startedAt: now, assignedById: auth.userId }))
  });
  await tx.user.updateMany({
    where: { id: { in: plan.joined.map((item) => item.userId) }, serviceLabel: { not: null } },
    data: { serviceLabel: null }
  });

  // Se asigna en silencio y luego se pone al día: con un archivo saldrían cientos de correos.
  const userIds = [...plan.moved];
  const required = await requiredCourses(tx, userIds);
  await applyAssignments(tx, [...required.values()].flat(), { assignedById: auth.userId, notify: false, automatic: true, now });
  await syncPeople(tx, { userIds, actorId: auth.userId, now });
  return createLinks(tx, {
    userIds: created,
    purpose: "ACTIVATION",
    lifetime: LINK_LIFETIME.ACTIVATION,
    createdById: auth.userId,
    now
  });
}
