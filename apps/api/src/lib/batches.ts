/**
 * Cambios que tocan a mucha gente. Van por partes, cada una en su transacción: con 500
 * personas, una sola se pasaría del tiempo límite y no se guardaría nada.
 *
 * Si algo falla a la mitad, lo ya guardado se queda, y repetir la misma petición termina lo
 * que faltó sin duplicar nada.
 */
import { syncPeople, type AssignmentResult } from "./assignments.js";
import { transaction, type Db } from "./notify.js";

export const PEOPLE_PER_BATCH = 200;

/**
 * Turno para lo que no puede ir a la par: asignar cursos, mover gente de servicio o dar de
 * alta un servicio. Dos peticiones juntas no se ven entre sí, así que las dos creerían que
 * falta hacerlo y saldría doble, con dos avisos para la misma persona.
 *
 * Va al principio de la transacción, antes de leer nada, y se suelta solo cuando termina.
 */
export async function takeTurn(tx: Db): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(734505)`;
}

/** Hace `work` con cada parte, una tras otra y cada una con su turno. */
export async function inBatches<T, R>(items: T[], size: number, work: (tx: Db, batch: T[]) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += size) {
    results.push(
      await transaction(async (tx) => {
        await takeTurn(tx);
        return work(tx, items.slice(start, start + size));
      })
    );
  }
  return results;
}

/** Cuántas asignaciones salieron, entre nuevas, retomadas y renovadas. */
export const granted = (result: AssignmentResult) => result.created + result.resumed + result.renewed;

/** Pone al día lo que le toca a esta gente. Devuelve cuántas asignaciones salieron. */
export async function syncInBatches(input: { userIds: string[]; actorId: string; now: Date }): Promise<number> {
  const results = await inBatches(input.userIds, PEOPLE_PER_BATCH, (tx, userIds) => syncPeople(tx, { ...input, userIds }));
  return results.reduce((sum, result) => sum + granted(result), 0);
}
