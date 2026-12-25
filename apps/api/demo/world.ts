/** Lo que comparten las partes de la historia: la API, el reloj, el azar y quién es quién. */
import type { PrismaClient } from "@prisma/client";
import { localParts, fromLocal } from "../src/lib/time.js";
import type { Guard, ServiceKey } from "./cast.js";
import type { Client, Who } from "./client.js";
import type { Clock } from "./clock.js";
import type { Random } from "./random.js";

export type World = {
  api: Client;
  clock: Clock;
  prisma: PrismaClient;
  random: Random;
  /** La hora de verdad a la que se pidieron los datos. Ahí termina la historia. */
  end: Date;
  /** Por clave: "karla", "luis"... */
  people: Map<string, Who>;
  guards: Map<string, Guard>;
  /** De la clave de cada curso y servicio a su identificador, y al revés para los cursos. */
  courses: Map<string, string>;
  courseKeys: Map<string, string>;
  services: Map<ServiceKey, string>;
};

/** Un momento, contando los días hacia atrás desde hoy. En negativo, días que vienen. */
export function momentOf(world: Pick<World, "end">, daysAgo: number, time = "09:00"): Date {
  const today = localParts(world.end);
  const [hour, minute] = time.split(":").map(Number);
  return fromLocal(today.year, today.month, today.day - daysAgo, hour, minute);
}

export function need<K, V>(map: Map<K, V>, key: K): V {
  const value = map.get(key);
  if (value === undefined) {
    throw new Error(`En los datos de ejemplo no existe "${String(key)}"`);
  }
  return value;
}
