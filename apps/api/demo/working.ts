/** Lo que hace el personal de TSC día con día: reforzar, capacitar en sitio y entregar constancias. */
import type { ReinforcementDetail, SessionDetail } from "../src/contract.js";
import type { ServiceKey } from "./cast.js";
import { CLIENTS } from "./cast.js";
import type { Who } from "./client.js";
import { momentOf, need, type World } from "./world.js";

const HOW = ["EN_SITIO", "EN_SITIO", "LLAMADA", "VIDEOLLAMADA"] as const;
const NOTES = [
  "Repasamos los puntos que falló con ejemplos de su caseta. Ya los explica con sus palabras.",
  "Lo vimos en el cambio de turno. Practicó el llenado y quedó bien.",
  "Tenía duda con los tiempos de aviso. Se aclaró y leyó otra vez la clase.",
  "Repaso de 20 minutos. Se le pidió leer dos veces cada pregunta."
];

/** Quien responde por la capacitación de un servicio en ese momento de la historia. */
function managerOf(world: World, service: ServiceKey | null): Who {
  const found = CLIENTS.flatMap((client) => client.services).find((item) => item.key === service);
  return need(world.people, found?.managers.find((key) => world.people.has(key)) ?? "mario");
}

const guardOf = (world: World, userId: string) =>
  [...world.guards.values()].find((guard) => world.people.get(guard.key)?.id === userId);

/** Refuerza a quien reprobó y le vuelve a abrir su examen. */
export async function reinforce(world: World): Promise<void> {
  const { prisma, clock, api, random, courseKeys } = world;
  const open = await prisma.reinforcement.findMany({
    where: { status: "PENDING", user: { status: "ACTIVE" } },
    orderBy: { createdAt: "asc" },
    select: { id: true, userId: true, courseId: true, createdAt: true, scheduledFor: true }
  });
  for (const item of open) {
    const guard = guardOf(world, item.userId);
    const courseKey = need(courseKeys, item.courseId);
    const days = (clock.now().getTime() - item.createdAt.getTime()) / 86_400_000;
    const waits = guard?.stops?.[courseKey] === "failed" || guard?.diary?.some((entry) => entry.course === courseKey && entry.exam === "fail");
    if (waits || days < 1 || random.chance(0.45)) {
      continue;
    }
    const manager = managerOf(world, guard?.service ?? null);
    const me = api.as(manager);
    await me.get<ReinforcementDetail>(`/reinforcements/${item.id}`);
    if (!item.scheduledFor) {
      const when = new Date(clock.now().getTime() + random.whole(1, 2) * 86_400_000);
      await me.put(`/reinforcements/${item.id}`, { assigneeId: manager.id, scheduledFor: when.toISOString() });
      if (random.chance(0.6)) {
        continue;
      }
    }
    await clock.forward(random.between(15, 30));
    await me.post(`/reinforcements/${item.id}/release`, { method: random.pick(HOW), notes: random.pick(NOTES) });
  }
}

export type SessionPlan = {
  service: ServiceKey;
  courseKey: string;
  title: string;
  place: string;
  startsAt: Date;
  durationMin: number;
  topics: string[];
};

export const PRACTICES: Record<string, Pick<SessionPlan, "title" | "durationMin" | "topics">> = {
  "conato-de-incendio": {
    title: "Práctica de extintores",
    durationMin: 90,
    topics: ["Tipos de fuego", "Uso del extintor", "Punto de reunión"]
  },
  "primeros-auxilios": {
    title: "Práctica de primeros auxilios",
    durationMin: 120,
    topics: ["Revisar a la persona", "Compresiones", "Posición lateral", "Llamar a emergencias"]
  }
};

/**
 * Quién sigue esperando la capacitación en sitio de un curso en un servicio, y sus compañeros, que
 * van de repaso. Quien tiene ese curso en su diario no va de repaso: ya está contado cuándo lo toma.
 */
async function invited(world: World, courseKey: string, service: ServiceKey) {
  const { prisma, courses, services } = world;
  const people = await prisma.user.findMany({
    where: { status: "ACTIVE", serviceAssignments: { some: { serviceId: need(services, service), endedAt: null } } },
    orderBy: { displayName: "asc" },
    select: { id: true, enrollments: { where: { courseId: need(courses, courseKey), status: "ACTIVE", trainedAt: null }, select: { id: true } } }
  });
  const waiting = people.filter((person) => person.enrollments.length > 0).map((person) => person.id);
  const others = people
    .map((person) => person.id)
    .filter((id) => !waiting.includes(id) && !guardOf(world, id)?.diary?.some((entry) => entry.course === courseKey));
  return { waiting, others };
}

/** Sin nadie esperando no hace falta la práctica, a menos que sea un repaso para todo el servicio. */
export async function scheduleSession(world: World, plan: SessionPlan, { forAll = false } = {}): Promise<string | null> {
  const { api, courses, services, random } = world;
  const { waiting, others } = await invited(world, plan.courseKey, plan.service);
  if (waiting.length === 0 && !forAll) {
    return null;
  }
  const userIds = [...waiting, ...others.filter(() => forAll || random.chance(0.4))];
  const manager = managerOf(world, plan.service);
  const { id } = await api.as(manager).post<SessionDetail>("/sessions", {
    title: plan.title,
    courseId: need(courses, plan.courseKey),
    serviceId: need(services, plan.service),
    instructorId: manager.id,
    place: plan.place,
    startsAt: plan.startsAt.toISOString(),
    durationMin: plan.durationMin,
    topics: plan.topics,
    userIds
  });
  return id;
}

/** Pasa lista, sube la hoja firmada y la cierra. Quien faltó se queda para la siguiente. */
export async function giveSession(world: World, sessionId: string, courseKey: string): Promise<void> {
  const { api, people, prisma, random } = world;
  const { instructorId } = await prisma.trainingSession.findUniqueOrThrow({ where: { id: sessionId }, select: { instructorId: true } });
  const manager = [...people.values()].find((person) => person.id === instructorId)!;
  const me = api.as(manager);
  const { attendances } = await me.get<SessionDetail>(`/sessions/${sessionId}`);
  await me.put(`/sessions/${sessionId}/attendance`, {
    items: attendances.map(({ person }) => {
      const guard = guardOf(world, person.id);
      const attended = guard?.stops?.[courseKey] !== "session" && random.chance(guard && guard.pace < 0.2 ? 0.5 : 0.94);
      return { userId: person.id, attended, practiceOk: attended ? random.chance(0.93) : null };
    })
  });
  const sheet = await me.get<Buffer>(`/sessions/${sessionId}/sheet.pdf`);
  await me.upload(`/sessions/${sessionId}/evidence`, { name: "Lista firmada.pdf", type: "application/pdf", bytes: sheet });
  await me.post(`/sessions/${sessionId}/close`);
}

/** Programa la siguiente práctica donde haya gente esperando desde hace días. */
export async function planPractices(world: World, daysAgo: number): Promise<Array<{ id: string; courseKey: string; endsAt: Date }>> {
  const { prisma, courses, services, random } = world;
  const planned: Array<{ id: string; courseKey: string; endsAt: Date }> = [];
  for (const [courseKey, practice] of Object.entries(PRACTICES)) {
    for (const service of services.keys()) {
      if (!courses.has(courseKey)) {
        continue;
      }
      const already = await prisma.trainingSession.count({
        where: { courseId: need(courses, courseKey), serviceId: need(services, service), status: "SCHEDULED" }
      });
      if (already > 0) {
        continue;
      }
      const startsAt = momentOf(world, daysAgo - random.whole(3, 5), random.pick(["08:30", "10:00", "16:00"]));
      const place = service === "almacen" ? "Patio de maniobras" : service === "plaza" ? "Sala de juntas de la plaza" : "Estacionamiento de visitas";
      const id = await scheduleSession(world, { ...practice, courseKey, service, place, startsAt });
      if (id) {
        planned.push({ id, courseKey, endsAt: new Date(startsAt.getTime() + (practice.durationMin + 10) * 60_000) });
      }
    }
  }
  return planned;
}

const PAPER = {
  PRINTED: { printedAt: null },
  SIGNED: { printedAt: { not: null }, signedAt: null },
  DELIVERED: { signedAt: { not: null }, deliveredAt: null }
} as const;

/** El camino del papel: los lunes se imprimen, los miércoles se firman y los viernes se entregan. */
export async function movePaper({ prisma, api, people }: World, step: keyof typeof PAPER): Promise<void> {
  const rows = await prisma.certificate.findMany({ where: { status: "ISSUED", ...PAPER[step] }, select: { id: true } });
  if (rows.length > 0) {
    await api.as(need(people, "rosa")).post("/certificates/track", {
      ids: rows.map((row) => row.id),
      step,
      ...(step === "DELIVERED" ? { note: "Entregada en el servicio, en el cambio de turno" } : {})
    });
  }
}

/** Quien está por vencer se renueva solo. A quien ya venció lo renueva la administración. */
export async function renew(world: World): Promise<void> {
  const { prisma, clock, random, api, people, courseKeys } = world;
  const soon = new Date(clock.now().getTime() + 29 * 86_400_000);
  const rows = await prisma.enrollment.findMany({
    where: { status: "COMPLETED", accreditedUntil: { lte: soon }, user: { status: "ACTIVE" } },
    orderBy: [{ accreditedUntil: "asc" }, { id: "asc" }],
    select: { id: true, userId: true, courseId: true, accreditedUntil: true }
  });
  for (const row of rows) {
    const guard = guardOf(world, row.userId);
    if (!guard || guard.stops?.[need(courseKeys, row.courseId)] === "no-renew") {
      continue;
    }
    if (row.accreditedUntil! > clock.now()) {
      if (random.chance(guard.pace * 0.15)) {
        await api.as(need(people, guard.key)).post(`/courses/${row.courseId}/renew`);
      }
    } else if (random.chance(0.3)) {
      await api.as(need(people, "karla")).post("/assignments/bulk", { ids: [row.id], action: "RENEW" });
    }
  }
}
