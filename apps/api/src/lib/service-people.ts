/**
 * Gente que entra, cambia de puesto o sale de un servicio. En los tres casos se le pone al
 * día lo que ese servicio le pide, dentro de la misma transacción.
 */
import { getPrisma } from "@tsc-capacita/db";
import { syncPeople } from "./assignments.js";
import { isAdmin, type AuthContext } from "./auth.js";
import { granted, inBatches, PEOPLE_PER_BATCH, takeTurn } from "./batches.js";
import { forbidden } from "./http.js";
import { transaction } from "./notify.js";
import { listText } from "./text.js";

/** Quién trabaja hoy en estos servicios, sin repetir. */
export async function peopleIn(serviceIds: string[]): Promise<string[]> {
  const rows = await getPrisma().serviceAssignment.findMany({
    where: { serviceId: { in: serviceIds }, endedAt: null },
    distinct: ["userId"],
    select: { userId: true }
  });
  return rows.map((row) => row.userId);
}

type Joined = {
  /** Quienes no estaban y entraron. */
  joined: string[];
  /** Servicios que alguien dejó para venirse a este. */
  left: string[];
  /** Asignaciones que salieron. */
  assigned: number;
};

/** Mete gente a un servicio. A quien ya estaba se le deja con su puesto. */
export async function joinService(input: {
  serviceId: string;
  userIds: string[];
  position: string | null;
  move: boolean;
  actorId: string;
  now: Date;
}): Promise<Joined> {
  const { serviceId, actorId, now } = input;
  const results = await inBatches(input.userIds, PEOPLE_PER_BATCH, async (tx, userIds) => {
    const open = await tx.serviceAssignment.findMany({
      where: { userId: { in: userIds }, endedAt: null },
      select: { id: true, userId: true, serviceId: true, service: { select: { name: true } } }
    });
    const others = input.move ? open.filter((item) => item.serviceId !== serviceId) : [];
    if (others.length > 0) {
      await tx.serviceAssignment.updateMany({ where: { id: { in: others.map((item) => item.id) } }, data: { endedAt: now } });
    }
    const here = new Set(open.filter((item) => item.serviceId === serviceId).map((item) => item.userId));
    const joined = userIds.filter((id) => !here.has(id));
    await tx.serviceAssignment.createMany({
      data: joined.map((userId) => ({ userId, serviceId, position: input.position, startedAt: now, assignedById: actorId }))
    });
    // El nombre escrito a mano ya no dice nada: ahora tiene un servicio de verdad.
    await tx.user.updateMany({ where: { id: { in: joined }, serviceLabel: { not: null } }, data: { serviceLabel: null } });
    const assigned = granted(await syncPeople(tx, { userIds, actorId, now }));
    return { joined, left: others.map((item) => item.service.name), assigned };
  });
  return {
    joined: results.flatMap((item) => item.joined),
    left: [...new Set(results.flatMap((item) => item.left))],
    assigned: results.reduce((sum, item) => sum + item.assigned, 0)
  };
}

/** Un instructor no le quita gente a un servicio que lleva otra persona. */
export async function assertCanMove(auth: AuthContext, input: { serviceId: string; userIds: string[] }): Promise<void> {
  if (isAdmin(auth)) {
    return;
  }
  const foreign = await getPrisma().user.findMany({
    where: {
      id: { in: input.userIds },
      serviceAssignments: {
        some: {
          endedAt: null,
          serviceId: { not: input.serviceId },
          service: { status: "ACTIVE", managers: { none: { userId: auth.userId } } }
        }
      }
    },
    orderBy: { displayName: "asc" },
    select: { displayName: true }
  });
  if (foreign.length > 0) {
    const names = listText(foreign.map((person) => person.displayName), 3);
    const [work, stay] = foreign.length === 1 ? ["trabaja", "trabaje"] : ["trabajan", "trabajen"];
    throw forbidden(`${names} ${work} en otro servicio que no llevas. Deja que ${stay} en los dos, o pídele el cambio a la administración.`);
  }
}

/** Cambia el puesto de alguien en un servicio. Null si no trabaja ahí. */
export async function changePosition(input: {
  serviceId: string;
  userId: string;
  position: string | null;
  actorId: string;
  now: Date;
}): Promise<{ name: string; before: string | null } | null> {
  const where = { serviceId: input.serviceId, userId: input.userId, endedAt: null };
  return transaction(async (tx) => {
    await takeTurn(tx);
    const current = await tx.serviceAssignment.findFirst({
      where,
      orderBy: { startedAt: "desc" },
      select: { position: true, user: { select: { displayName: true } } }
    });
    if (!current) {
      return null;
    }
    await tx.serviceAssignment.updateMany({ where, data: { position: input.position } });
    await syncPeople(tx, { userIds: [input.userId], actorId: input.actorId, now: input.now });
    return { name: current.user.displayName, before: current.position };
  });
}

/** Saca a alguien de un servicio. Queda en su historia. Falso si ya no estaba. */
export async function leaveService(input: { serviceId: string; userId: string; actorId: string; now: Date }): Promise<boolean> {
  return transaction(async (tx) => {
    await takeTurn(tx);
    const { count } = await tx.serviceAssignment.updateMany({
      where: { serviceId: input.serviceId, userId: input.userId, endedAt: null },
      data: { endedAt: input.now }
    });
    if (count > 0) {
      await syncPeople(tx, { userIds: [input.userId], actorId: input.actorId, now: input.now });
    }
    return count > 0;
  });
}
