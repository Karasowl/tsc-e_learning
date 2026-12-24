/**
 * Un poco más de un año en la vida de la plataforma, contado día por día.
 *
 * Lo que tiene fecha (altas, cursos nuevos, cambios de servicio) está en `calendar`. Lo de
 * todos los días lo decide cada quien según sus costumbres: hay quien estudia seguido, quien
 * deja todo para el final y quien nunca entra. Así quedan datos de cada situación.
 */
import type { Prisma } from "@prisma/client";
import type {
  AnnouncementInput,
  ClientDetail,
  ClientReportDetail,
  ClientReportInput,
  JobProfile,
  PersonCreated,
  ServiceDetail,
  Signatory
} from "../src/contract.js";
import { closeExpiredAttempts } from "../src/lib/exam-closing.js";
import { sendReminders } from "../src/lib/reminders.js";
import { listText } from "../src/lib/text.js";
import { localParts } from "../src/lib/time.js";
import { CLIENTS, GUARDS, PASSWORD, SIGNATORIES, STAFF, STUDYING_STAFF, type Guard, type ProfileName, type ServiceKey } from "./cast.js";
import { demoFile } from "./client.js";
import { COURSES } from "./courses/index.js";
import { loadCourse } from "./load-course.js";
import { study } from "./studying.js";
import { giveSession, movePaper, planPractices, PRACTICES, reinforce, renew, scheduleSession } from "./working.js";
import { momentOf, need, type World } from "./world.js";

export const FIRST_DAY = 400;

/** Lunes se imprime, miércoles se firma y viernes se entrega. */
const PAPER_DAYS: Partial<Record<number, "PRINTED" | "SIGNED" | "DELIVERED">> = { 1: "PRINTED", 3: "SIGNED", 5: "DELIVERED" };

type Moment = { at: Date; run: () => Promise<unknown> };

/** Quién armó cada curso, cuándo se publicó y qué servicios lo piden, con sus días de plazo. */
const CATALOG: Array<{ course: string; author: string; ago: number; services?: Partial<Record<ServiceKey, number>>; owner?: ServiceKey }> = [
  { course: "control-de-accesos", author: "mario", ago: 396 },
  { course: "bitacora-y-reportes", author: "diana", ago: 389 },
  { course: "rondines", author: "mario", ago: 340 },
  { course: "trato-y-conflictos", author: "diana", ago: 322, services: { encinos: 15, plaza: 15, oficinas: 15 } },
  { course: "conato-de-incendio", author: "mario", ago: 290, services: { planta: 20, almacen: 20 } },
  { course: "consignas-residencial", author: "diana", ago: 274, services: { encinos: 10 }, owner: "encinos" },
  { course: "consignas-planta", author: "mario", ago: 262, services: { planta: 15 }, owner: "planta" },
  { course: "primeros-auxilios", author: "diana", ago: 205, services: { planta: 30, plaza: 30 } },
  { course: "extorsion-y-amenaza", author: "diana", ago: 158, services: { encinos: 15, plaza: 20 } },
  { course: "cadena-de-suministro", author: "mario", ago: 121, services: { planta: 25, almacen: 20 } },
  { course: "consignas-almacen", author: "mario", ago: 104, services: { almacen: 10 }, owner: "almacen" },
  { course: "jefe-de-turno", author: "karla", ago: 74 }
];

const PROFILE_COURSES: Record<ProfileName, string[]> = {
  Guardia: ["control-de-accesos", "bitacora-y-reportes", "rondines"],
  "Jefe de turno": ["trato-y-conflictos", "conato-de-incendio", "jefe-de-turno"],
  "Jefe de servicio": ["extorsion-y-amenaza", "primeros-auxilios", "cadena-de-suministro"]
};

export async function tellStory(world: World): Promise<void> {
  const { clock, end } = world;
  const calendar = scriptedMoments(world);
  const at = (ago: number, time: string) => momentOf(world, ago, time);

  for (let ago = FIRST_DAY; ago >= 0; ago -= 1) {
    const today: Moment[] = calendar.filter((moment) => moment.at >= at(ago, "00:00") && moment.at < at(ago - 1, "00:00"));
    const add = (time: string, run: () => Promise<unknown>) => today.push({ at: at(ago, time), run });

    // Los recordatorios de hace meses ya nadie los ve: de esos basta uno de vez en cuando.
    if (ago <= 45 || ago % 6 === 0) {
      add("09:05", () => sendReminders(clock.now()));
    }
    add("08:40", () => reinforce(world));
    add("11:30", () => renew(world));
    if (ago > 9 && ago % 7 === 2) {
      add("12:00", async () => {
        for (const { id, courseKey, endsAt } of await planPractices(world, ago)) {
          calendar.push({ at: endsAt, run: () => giveSession(world, id, courseKey) });
        }
      });
    }
    const paper = PAPER_DAYS[at(ago, "12:00").getUTCDay()];
    if (paper && (ago > 6 || paper === "PRINTED")) {
      add("10:15", () => movePaper(world, paper));
    }
    for (const visit of await todaysVisits(world, ago)) {
      today.push(visit);
    }

    for (const moment of today.sort((a, b) => a.at.getTime() - b.at.getTime())) {
      if (moment.at >= end) {
        break;
      }
      await clock.moveTo(moment.at);
      await moment.run();
      await closeExpiredAttempts(clock.now());
    }
  }
}

/**
 * De una máquina de pruebas no sale ningún correo: se marcan como quedarían en un día normal.
 * Casi todos se entregan, algunos rebotan y el último sigue en la fila.
 */
export async function settleEmails({ prisma, random }: World): Promise<void> {
  const waiting = await prisma.notificationLog.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "desc" },
    select: { id: true, sentTo: true, payload: true }
  });
  const failed = waiting.slice(1).filter((_, index) => index === 2 || random.chance(0.02));
  for (const { id, sentTo, payload } of failed) {
    const problem = `No se pudo entregar a ${listText(sentTo, 3)}. Puede que la dirección esté mal escrita o ya no exista.`;
    await prisma.notificationLog.update({
      where: { id },
      data: { status: "FAILED", attempts: 6, payload: { ...(payload as Prisma.JsonObject), problem } }
    });
  }
  await prisma.notificationLog.updateMany({
    where: { status: "PENDING", id: { not: waiting[0]?.id ?? "" } },
    data: { status: "SENT", attempts: 1 }
  });
}

/** El personal lee sus avisos a diario: solo le quedan pendientes los de los últimos dos días. */
export async function readNotices({ prisma, people, end }: World): Promise<void> {
  const staff = ["irene", ...STAFF.map(({ key }) => key)].map((key) => need(people, key).id);
  await prisma.$executeRaw`
    UPDATE "Notification" SET "readAt" = "createdAt" + interval '2 hours'
    WHERE "readAt" IS NULL AND "userId" = ANY(${staff}) AND "createdAt" < ${new Date(end.getTime() - 2 * 86_400_000)}`;
}

/** La última vez que entró cada quien fue el día de lo último que hizo. */
export async function settleLogins({ prisma }: World): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "User" SET "lastLoginAt" = seen.at
    FROM (
      SELECT "userId", max(at) AS at
      FROM (
        SELECT "userId", "lastSeenAt" AS at FROM "LessonProgress"
        UNION ALL SELECT "userId", "startedAt" FROM "QuizAttempt"
        UNION ALL SELECT "actorId", "createdAt" FROM "AuditEvent" WHERE "actorId" IS NOT NULL
      ) did
      GROUP BY "userId"
    ) seen
    WHERE "User".id = seen."userId" AND ("User"."lastLoginAt" IS NULL OR "User"."lastLoginAt" < seen.at)`;
}

/** Quiénes van a estudiar hoy, a qué hora y qué curso: el que se les vence primero. */
async function todaysVisits(world: World, ago: number): Promise<Moment[]> {
  const { prisma, random, people, courseKeys, guards } = world;
  const open = await prisma.enrollment.findMany({
    where: { status: "ACTIVE", reinforcementPending: false, course: { status: "PUBLISHED" }, user: { status: "ACTIVE" } },
    orderBy: [{ expiresAt: { sort: "asc", nulls: "last" } }, { enrolledAt: "asc" }, { course: { title: "asc" } }],
    select: { userId: true, courseId: true, trainedAt: true, progressPercent: true, course: { select: { requiresSession: true } } }
  });
  const moments: Moment[] = [];
  for (const guard of guards.values()) {
    const who = people.get(guard.key);
    // El día que se va ya no estudia.
    if (!who || guard.leaves === ago) {
      continue;
    }
    for (const entry of guard.diary ?? []) {
      if (entry.ago === ago) {
        moments.push({
          at: momentOf(world, ago, entry.time),
          run: () => study(world, guard, { courseKey: entry.course, exam: entry.exam, ...(entry.lessons ? { lessons: entry.lessons } : {}) })
        });
      }
    }
    if (!random.chance(guard.pace)) {
      continue;
    }
    const next = open.find(({ userId, courseId, course, trainedAt, progressPercent }) => {
      const key = need(courseKeys, courseId);
      const stop = guard.stops?.[key];
      // Con las clases vistas, un curso con práctica se queda esperando a que se la den.
      const waits = course.requiresSession && !trainedAt && Number(progressPercent) > 70;
      return userId === who.id && !waits && !guard.diary?.some((entry) => entry.course === key) && !(typeof stop === "number" && Number(progressPercent) > 0);
    });
    if (next) {
      const time = `${String(random.whole(7, 21)).padStart(2, "0")}:${String(random.whole(0, 59)).padStart(2, "0")}`;
      const exam = random.chance(0.015) ? { exam: "abandon" as const } : {};
      moments.push({ at: momentOf(world, ago, time), run: () => study(world, guard, { courseKey: need(courseKeys, next.courseId), ...exam }) });
    }
  }
  return moments;
}

// ---------------------------------------------------------------------------
// Lo que tiene fecha
// ---------------------------------------------------------------------------

function scriptedMoments(world: World): Moment[] {
  const { api, people, services, courses, clock } = world;
  const list: Moment[] = [];
  const on = (ago: number, time: string, run: () => Promise<unknown>) => list.push({ at: momentOf(world, ago, time), run });
  const as = (key: string) => api.as(need(people, key));
  const activate = async (key: string, created: PersonCreated) => {
    people.set(key, { id: created.person.id, name: created.person.name });
    return created.access.url.split("/").at(-1)!;
  };

  // El personal
  for (const { key, since, permissions, signature, bio, ...person } of STAFF) {
    on(since, "09:30", async () => {
      const token = await activate(key, await as("irene").post<PersonCreated>("/people", person));
      await clock.forward(25);
      await api.as(null).post(`/auth/invitation/${token}/activate`, { password: PASSWORD });
      if (permissions) {
        await as("irene").put(`/staff/${need(people, key).id}/permissions`, { permissions });
      }
      if (bio) {
        await as(key).put("/me", { bio });
      }
      if (signature) {
        await as(key).upload("/me/signature", await demoFile(signature));
      }
    });
  }
  on(398, "12:00", async () => {
    await as("irene").put("/settings/support", { name: "Capital humano de TSC", whatsapp: "7220000900", email: "capacitacion@tsc.local" });
    for (const { signature, ...person } of SIGNATORIES) {
      const { id } = await as("irene").post<Signatory>("/signatories", person);
      await as("irene").upload(`/signatories/${id}/signature`, await demoFile(signature));
    }
    await as("karla").post("/email-rules", { event: "QUIZ_FAILED", recipients: ["capacitacion@tsc.local"], enabled: true });
    await as("karla").post("/email-rules", { event: "CERTIFICATE_ISSUED", recipients: ["rh@tsc.local"], enabled: true });
  });

  // Clientes y servicios
  for (const { key: _key, since, services: sites, ...client } of CLIENTS) {
    on(since, "13:00", async () => {
      const { id: clientId } = await as("karla").post<ClientDetail>("/clients", client);
      for (const { key, managers: _managers, ...service } of sites) {
        const { id } = await as("karla").post<ServiceDetail>("/services", { ...service, clientId });
        services.set(key, id);
        await askForCourses(world, key);
      }
    });
    // Quien capacita puede llegar después que el cliente.
    on(Math.min(since, 388), "14:00", async () => {
      for (const { key, managers } of sites) {
        await as("karla").put(`/services/${need(services, key)}/managers`, { userIds: managers.filter((name) => people.has(name)).map((name) => need(people, name).id) });
      }
    });
  }
  on(199, "10:00", () =>
    as("karla").put(`/services/${need(services, "plaza")}/managers`, { userIds: ["ernesto", "diana"].map((key) => need(people, key).id) })
  );

  // Cursos: cada uno se publica, entra a los servicios que lo piden y a los puestos que lo llevan
  for (const { course, author, ago, owner, services: wantedBy = {} } of CATALOG) {
    on(ago, "10:30", async () => {
      const demo = COURSES.find((item) => item.key === course)!;
      const id = await loadCourse(api, { author: need(people, author), boss: need(people, "karla") }, demo, owner ? need(services, owner) : undefined);
      courses.set(course, id);
      world.courseKeys.set(id, course);
      if (demo.kind === "SITE_ORDERS") {
        await as("karla").put(`/admin/courses/${id}`, { approvedByName: "Coordinación del cliente", approvedAt: clock.now().toISOString() });
      }
      await as(author).post(`/admin/courses/${id}/publish`);
      await clock.forward(20);
      for (const service of Object.keys(wantedBy) as ServiceKey[]) {
        await askForCourses(world, service);
      }
      const profile = (Object.keys(PROFILE_COURSES) as ProfileName[]).find((name) => PROFILE_COURSES[name].includes(course));
      if (profile) {
        const current = (await as("karla").get<JobProfile[]>("/job-profiles")).find((item) => item.name === profile)!;
        await as("karla").put(`/job-profiles/${current.id}`, {
          name: profile,
          description: current.description,
          level: current.level,
          courseIds: PROFILE_COURSES[profile].flatMap((key) => courses.get(key) ?? [])
        });
      }
    });
  }

  for (const { key, course, days } of STUDYING_STAFF) {
    for (const [round, ago] of days.entries()) {
      on(ago, "19:20", async () => {
        if (round > 0) {
          await as(key).post(`/courses/${need(courses, course)}/renew`);
        }
        await study(world, { key, skill: 1 }, { courseKey: course, lessons: 20, exam: "pass" });
      });
    }
  }

  for (const guard of GUARDS) {
    hire(world, guard, on);
  }
  recentDays(world, on);
  return list;
}

/** Los cursos que el servicio le pide a su gente, de los que ya están publicados. */
async function askForCourses({ api, people, services, courses }: World, service: ServiceKey) {
  const serviceId = services.get(service);
  if (serviceId) {
    await api.as(need(people, "karla")).put(`/services/${serviceId}/courses`, {
      courses: CATALOG.flatMap((item) => {
        const courseId = courses.get(item.course);
        const dueDays = item.services?.[service];
        return courseId && dueDays ? [{ courseId, dueDays }] : [];
      })
    });
  }
}

type Schedule = (ago: number, time: string, run: () => Promise<unknown>) => void;

function hire(world: World, guard: Guard, on: Schedule) {
  const { api, people, services, clock, prisma } = world;
  const rosa = () => api.as(need(people, "rosa"));
  let link = "";
  on(guard.hired, "11:10", async () => {
    const profile = await prisma.jobProfile.findUniqueOrThrow({ where: { name: guard.profile }, select: { id: true } });
    const { person, access } = await rosa().post<PersonCreated>("/people", {
      name: guard.name,
      employeeCode: guard.code,
      jobProfileId: profile.id,
      hiredAt: clock.now().toISOString(),
      ...(guard.email ? { email: guard.email } : {}),
      ...(guard.phone ? { phone: guard.phone } : {}),
      ...(guard.service ? { serviceId: need(services, guard.service) } : {}),
      ...(guard.position ? { position: guard.position } : {})
    });
    people.set(guard.key, { id: person.id, name: person.name });
    link = access.url.split("/").at(-1)!;
    if (guard.covers) {
      await api.as(need(people, "karla")).post(`/services/${need(services, guard.covers)}/people`, { userIds: [person.id], position: "Comodín" });
    }
  });
  if (guard.activates !== null) {
    on(guard.hired - (guard.activates ?? 0), "11:55", () => api.as(null).post(`/auth/invitation/${link}/activate`, { password: PASSWORD }));
  }
  if (guard.leaves) {
    on(guard.leaves, "17:30", () => rosa().put(`/people/${need(people, guard.key).id}/status`, { status: "DISABLED" }));
  }
}

const REPORT_OPTIONS: ClientReportInput["options"] = {
  summary: true,
  courses: true,
  people: true,
  scores: false,
  certificates: true,
  topics: true,
  sessions: true,
  pending: true,
  pendingNames: false,
  activeOnly: true
};

/** Lo último que pasó, para que cada pantalla tenga algo que enseñar hoy. */
function recentDays(world: World, on: Schedule) {
  const { api, people, services, courses, prisma } = world;
  const as = (key: string) => api.as(need(people, key));
  const announce = (author: string, input: Omit<AnnouncementInput, "publish">, publish = true) =>
    as(author).post("/announcements", { ...input, publish });

  on(60, "09:40", () =>
    announce("karla", {
      scope: "GLOBAL",
      title: "Nuevo número para reportar novedades",
      body: "Desde hoy, las novedades urgentes se reportan a la extensión 101 de la base.\n\nAnótala en tu bitácora y pásala a tu relevo."
    })
  );
  on(75, "12:20", () => replaceCertificate(world));
  on(70, "10:00", async () => {
    // Teresa ya hacía el trabajo de jefe de turno: ahora también lo dice su expediente.
    const profile = await prisma.jobProfile.findUniqueOrThrow({ where: { name: "Jefe de turno" }, select: { id: true } });
    const guard = need(world.guards, "teresa");
    await as("rosa").put(`/people/${need(people, "teresa").id}`, {
      name: guard.name,
      employeeCode: guard.code,
      phone: guard.phone,
      jobProfileId: profile.id,
      serviceId: need(services, "almacen"),
      position: "Jefe de turno"
    });
  });
  on(50, "10:20", async () => {
    await as("rosa").upload(`/people/${need(people, "carmen").id}/external-certificates`, await demoFile("lista-rondin.pdf"), {
      title: "Curso de brigada contra incendio",
      issuer: "Centro de capacitación de ejemplo"
    });
  });
  on(20, "12:10", () =>
    reportOf(world, "planta", {
      sent: true,
      plan:
        "El personal de nuevo ingreso termina sus cursos dentro de su plazo de 15 días y toma la práctica de extintores en la planta.\n" +
        "Cada lunes, quien supervisa el servicio confirma con ustedes quién falta por acreditar."
    })
  );
  on(14, "09:15", () =>
    announce("mario", {
      scope: "COURSE",
      courseId: need(courses, "conato-de-incendio"),
      title: "Práctica de extintores",
      body: "Lleva ropa de algodón y zapato cerrado. Si te toca guardia ese día, avisa a tu jefe de turno para cubrir tu puesto."
    })
  );
  // Luis cambia de servicio
  on(12, "08:00", () =>
    as("karla").post(`/services/${need(services, "planta")}/people`, {
      userIds: [need(people, "luis").id],
      position: "Acceso peatonal",
      move: true
    })
  );
  on(7, "12:30", async () => {
    const startsAt = momentOf(world, 4, "08:30");
    const practice = PRACTICES["conato-de-incendio"]!;
    const id = await scheduleSession(world, { ...practice, courseKey: "conato-de-incendio", service: "planta", place: "Patio norte de la planta", startsAt }, { forAll: true });
    if (id) {
      on(4, "10:10", () => giveSession(world, id, "conato-de-incendio"));
    }
  });
  on(8, "16:20", () => pauseOne(world, "norma", "primeros-auxilios", "Primero termina los cursos que ya empezó."));
  on(6, "11:00", () => draftCourses(world));
  on(3, "17:05", () =>
    announce("diana", {
      scope: "SERVICE",
      serviceId: need(services, "encinos"),
      title: "Obra en la caseta sur",
      body: "Toda esta semana la caseta sur está cerrada por obra. Las visitas y los proveedores entran por la principal."
    })
  );
  on(3, "12:40", () => reportOf(world, "encinos", { sent: false }));
  on(3, "13:10", () => withdrawCertificate(world));
  on(2, "13:00", async () => {
    const auxilios = PRACTICES["primeros-auxilios"]!;
    const extintores = PRACTICES["conato-de-incendio"]!;
    await scheduleSession(world, { ...auxilios, courseKey: "primeros-auxilios", service: "plaza", place: "Sala de juntas de la plaza", startsAt: momentOf(world, 1, "16:00") }, { forAll: true });
    await scheduleSession(world, { ...auxilios, courseKey: "primeros-auxilios", service: "planta", place: "Comedor de la planta", startsAt: momentOf(world, -2, "09:00") }, { forAll: true });
    await scheduleSession(world, { ...extintores, courseKey: "conato-de-incendio", service: "almacen", place: "Patio de maniobras", startsAt: momentOf(world, -6, "10:00") }, { forAll: true });
  });
  on(1, "09:20", async () => {
    // El refuerzo de Luis ya tiene fecha. El de Norma todavía no lo toma nadie.
    const mario = need(people, "mario");
    const item = await prisma.reinforcement.findFirst({ where: { userId: need(people, "luis").id, status: "PENDING" }, select: { id: true } });
    if (item) {
      await as("mario").put(`/reinforcements/${item.id}`, { assigneeId: mario.id, scheduledFor: momentOf(world, -1, "10:00").toISOString() });
    }
  });
  on(1, "18:15", () =>
    announce("karla", { scope: "GLOBAL", title: "Convivio de fin de mes", body: "Falta confirmar el lugar y la hora." }, false)
  );
}

/** El reporte de los últimos tres meses completos para un cliente. */
async function reportOf(world: World, service: ServiceKey, { sent, plan = null }: { sent: boolean; plan?: string | null }) {
  const { api, people, services, clock, prisma } = world;
  const me = api.as(need(people, "karla"));
  const serviceId = need(services, service);
  const { clientId, name } = await prisma.service.findUniqueOrThrow({ where: { id: serviceId }, select: { clientId: true, name: true } });
  const now = localParts(clock.now());
  const from = new Date(Date.UTC(now.year, now.month - 4, 1, 12));
  const to = new Date(Date.UTC(now.year, now.month - 1, 0, 12));
  const month = (date: Date, year?: "numeric") => new Intl.DateTimeFormat("es-MX", { month: "long", year, timeZone: "UTC" }).format(date);
  const { id } = await me.post<ClientReportDetail>("/client-reports", {
    clientId,
    serviceId,
    title: `Capacitación de ${month(from)} a ${month(to, "numeric")}, ${name}`,
    from: from.toISOString(),
    to: to.toISOString(),
    intro: "Este es el avance de capacitación del personal asignado a su servicio.",
    plan,
    options: REPORT_OPTIONS
  } satisfies ClientReportInput);
  if (sent) {
    await clock.forward(12);
    await me.put(`/client-reports/${id}/sent`, { via: "WhatsApp" });
  }
}

/** Alguien pidió una pausa: su plazo deja de correr hasta que se le reanude. */
async function pauseOne({ prisma, api, people, courses }: World, key: string, course: string, reason: string) {
  const { id } = await prisma.enrollment.findUniqueOrThrow({
    where: { userId_courseId: { userId: need(people, key).id, courseId: need(courses, course) } },
    select: { id: true }
  });
  await api.as(need(people, "karla")).post("/assignments/bulk", { ids: [id], action: "PAUSE", reason });
}

async function someCertificate({ prisma, people }: World, key: string) {
  return prisma.certificate.findFirst({
    where: { userId: need(people, key).id, status: "ISSUED" },
    orderBy: { issuedAt: "desc" },
    select: { id: true, userId: true, courseId: true }
  });
}

/** Una constancia salió mal: se revoca y se emite otra. */
async function replaceCertificate(world: World) {
  const wrong = await someCertificate(world, "roberto");
  if (wrong) {
    const me = world.api.as(need(world.people, "rosa"));
    await me.post(`/certificates/${wrong.id}/revoke`, { reason: "El nombre salió con una falta. Se emite otra." });
    await world.clock.forward(4);
    await me.post("/certificates", { userId: wrong.userId, courseId: wrong.courseId });
  }
}

/** Otra se revocó y todavía nadie emite la que la sustituye. */
async function withdrawCertificate(world: World) {
  const wrong = await someCertificate(world, "juan");
  if (wrong) {
    await world.api.as(need(world.people, "rosa")).post(`/certificates/${wrong.id}/revoke`, { reason: "Faltó el segundo apellido." });
  }
}

/** Cursos sin publicar: uno por revisar, uno devuelto con comentarios, otro a medias y unas consignas en borrador. */
async function draftCourses(world: World) {
  const { api, people, services, courses } = world;
  const mario = api.as(need(people, "mario"));
  const diana = api.as(need(people, "diana"));
  const copy = await mario.post<{ id: string }>(`/admin/courses/${need(courses, "rondines")}/duplicate`, { title: "Rondines de noche" });
  await mario.post(`/admin/courses/${copy.id}/request-review`, { note: "Es el de rondines con lo que cambia de noche. Falta tu visto bueno." });
  await mario.post("/admin/courses", { title: "Uso del radio", kind: "COURSE", excerpt: "Claves, turnos para hablar y qué hacer si no hay señal." });
  await diana.post("/admin/courses", { title: "Consignas de Plaza Mirador", kind: "SITE_ORDERS", serviceId: need(services, "plaza") });
  const plaza = await diana.post<{ id: string }>(`/admin/courses/${need(courses, "trato-y-conflictos")}/duplicate`, { title: "Trato en centros comerciales" });
  await diana.post(`/admin/courses/${plaza.id}/request-review`);
  await world.clock.forward(90);
  await api.as(need(people, "karla")).post(`/admin/courses/${plaza.id}/return`, {
    note: "Va bien. Falta un caso de estacionamiento, y el examen todavía trae las preguntas del curso original."
  });
}
