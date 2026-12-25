/** Alta y nombre de un servicio, igual si se crea a mano o a partir de lo que ya estaba escrito. */
import { badRequest } from "./http.js";
import { duplicate } from "./fields.js";
import type { Db } from "./notify.js";
import { normalizeText } from "./search.js";

/**
 * Dos servicios del mismo cliente no se pueden llamar igual: nadie sabría a cuál va la gente.
 * Se llama con el turno tomado, para que dos altas a la vez no se cuelen.
 */
export async function assertServiceNameFree(
  tx: Db,
  input: { name: string; clientId: string | null; exceptId?: string }
): Promise<void> {
  const services = await tx.service.findMany({ where: { clientId: input.clientId }, select: { id: true, name: true, status: true } });
  const same = services.find((service) => service.id !== input.exceptId && normalizeText(service.name) === normalizeText(input.name));
  if (same) {
    const found = input.clientId ? "Ese cliente ya tiene un servicio con ese nombre" : "Ya hay un servicio con ese nombre";
    throw duplicate("name", same.status === "ARCHIVED" ? `${found}, archivado. Actívalo en lugar de crear otro.` : `${found}.`);
  }
}

export async function assertClientActive(tx: Db, clientId: string | null): Promise<void> {
  if (clientId && (await tx.client.count({ where: { id: clientId, status: "ACTIVE" } })) === 0) {
    throw badRequest("Ese cliente ya no está activo. Elige otro.", { clientId: "Elige un cliente activo." });
  }
}
