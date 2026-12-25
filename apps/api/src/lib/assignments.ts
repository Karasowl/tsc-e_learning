/**
 * Asignar cursos. Todas las pantallas que le ponen un curso a alguien pasan por aquí,
 * para que las reglas sean las mismas:
 *
 *  - Quien ya lo acreditó y sigue vigente, se queda igual.
 *  - Quien lo acreditó y ya venció, empieza una vuelta nueva.
 *  - Quien lo tiene abierto, lo conserva con su avance y su plazo.
 *  - Quien lo tenía en pausa, lo retoma donde iba. Si la pausa la puso alguien a mano, solo
 *    cuando otra persona se lo asigna: ponerlo al día por su servicio o su puesto la respeta.
 *
 * Plazo: el que se indique, si no el del servicio, si no el del curso. En los cursos
 * con capacitación en sitio empieza a correr cuando se registra que la tomó.
 */
import type { Enrollment, PauseReason, Prisma } from "@prisma/client";
import { refreshProgress } from "./completion.js";
import { courseAppliesTo } from "./compliance.js";
import { coursesAssigned, trainingRegistered } from "./events.js";
import type { Db } from "./notify.js";
import { cancelReinforcements, reopenReinforcements } from "./reinforcement.js";
import { endOfLocalDay } from "./time.js";
import { isAccredited } from "./training-status.js";

export type AssignmentRequest = {
  userId: string;
  courseId: string;
  /** Días de plazo. Sin indicar: los del curso. Null: sin fecha límite. */
  dueDays?: number | null | undefined;
  /** Fecha límite exacta. Manda sobre los días. */
  dueAt?: Date | undefined;
  /** Servicio que lo pide. */
  serviceId?: string | null | undefined;
  /** Quién le dio la capacitación en sitio, que es quien firma la constancia. Sin indicar: quien asigna. */
  trainedById?: string | undefined;
  /** Se retoma una pausa o asistió a una capacitación en sitio. Nadie lo pide de nuevo, y sigue siendo de quien lo asignó. */
  resume?: boolean | undefined;
};

export type AssignmentResult = {
  /** Se les asignó por primera vez. */
  created: number;
  /** Lo tenían en pausa y lo retoman. */
  resumed: number;
  /** Ya había vencido y empiezan otra vuelta. */
  renewed: number;
  /** Ya lo tenían abierto o vigente. */
  already: number;
  /** Cursos que todavía no están publicados: no se asignan. */
  unpublished: string[];
};

/**
 * Último día para acreditar, contado desde que tomó la capacitación. Si se registró tan tarde
 * que ese día ya pasó, se cuenta desde hoy: nadie recibe un plazo vencido.
 */
function deadline(from: Date, dueDays: number, now: Date): Date {
  const date = endOfLocalDay(from, dueDays);
  return date < now ? endOfLocalDay(now, dueDays) : date;
}

function dueDates(
  course: { requiresSession: boolean; defaultDueDays: number | null },
  request: Pick<AssignmentRequest, "dueDays" | "dueAt">,
  trainedAt: Date | null,
  now: Date
): { dueDays: number | null; expiresAt: Date | null } {
  if (request.dueAt) {
    return { dueDays: null, expiresAt: endOfLocalDay(request.dueAt) };
  }
  const dueDays = request.dueDays === undefined ? course.defaultDueDays : request.dueDays;
  if (dueDays === null) {
    return { dueDays: null, expiresAt: null };
  }
  const waiting = course.requiresSession && trainedAt === null;
  return { dueDays, expiresAt: waiting ? null : deadline(trainedAt ?? now, dueDays, now) };
}

/**
 * Fecha límite con la que quedaría alguien si se le registra la capacitación. Null: no se le mueve
 * la que tiene, o el curso no lleva plazo. Son las mismas reglas que applyAssignments y registerTraining.
 */
export function dueOnceTrained(
  course: { requiresSession: boolean; defaultDueDays: number | null },
  current: Pick<Enrollment, "status" | "trainedAt" | "dueDays" | "completedAt" | "accreditedAt" | "accreditedUntil"> | undefined,
  trainedAt: Date,
  now: Date
): Date | null {
  if (current?.status === "ACTIVE" || current?.status === "EXPIRED") {
    const waiting = course.requiresSession && current.trainedAt === null;
    return waiting && current.dueDays !== null ? deadline(trainedAt, current.dueDays, now) : null;
  }
  const finished = current !== undefined && (current.status === "COMPLETED" || current.completedAt !== null);
  return finished && isAccredited({ ...current, status: "COMPLETED" }, now) ? null : dueDates(course, {}, trainedAt, now).expiresAt;
}

/** Al quitar la pausa conserva su fecha límite. Si ya pasó, sus días corren desde hoy. */
export function dueAfterPause(
  row: { expiresAt: Date | null; dueDays: number | null },
  now: Date
): Pick<AssignmentRequest, "dueAt" | "dueDays"> {
  if (row.expiresAt && row.expiresAt > now) {
    return { dueAt: row.expiresAt };
  }
  if (row.dueDays !== null) {
    return { dueDays: row.dueDays };
  }
  // Tenía una fecha exacta y ya pasó: valen los días del curso.
  return row.expiresAt ? {} : { dueDays: null };
}

export async function applyAssignments(
  tx: Db,
  requests: AssignmentRequest[],
  options: {
    assignedById: string | null;
    trainedAt?: Date | null;
    notify?: boolean;
    /** Nadie lo está pidiendo a propósito: le toca por su servicio, su puesto o por ser para todos. */
    automatic?: boolean;
    /** La persona lo adelanta por gusto: queda a su nombre y no entra en su cumplimiento hasta que lo acredite. */
    ahead?: boolean;
    now: Date;
  }
): Promise<AssignmentResult> {
  const { now } = options;
  const trainedAt = options.trainedAt ?? null;
  const result: AssignmentResult = { created: 0, resumed: 0, renewed: 0, already: 0, unpublished: [] };

  // La misma persona y curso puede venir dos veces (dos servicios): vale la primera.
  const unique = new Map(requests.map((request) => [`${request.userId}:${request.courseId}`, request] as const).reverse());
  if (unique.size === 0) {
    return result;
  }

  const courseIds = [...new Set(requests.map((request) => request.courseId))];
  const userIds = [...new Set(requests.map((request) => request.userId))];
  const readEnrollments = () => tx.enrollment.findMany({ where: { courseId: { in: courseIds }, userId: { in: userIds } } });
  const [courses, before] = await Promise.all([
    tx.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, title: true, status: true, requiresSession: true, defaultDueDays: true }
    }),
    readEnrollments()
  ]);
  // Lo que se retoma o se renueva se aparta y se vuelve a leer: si dos personas asignan lo mismo
  // a la vez, la segunda lo encuentra abierto y no empieza otra vuelta.
  let enrollments = before;
  const changing = before.filter((item) => item.status === "SUSPENDED" || (item.status === "COMPLETED" && !isAccredited(item, now)));
  if (changing.length > 0) {
    const ids = changing.map((item) => item.id);
    // Siempre en el mismo orden, para que dos operaciones se esperen en lugar de trabarse.
    await tx.$queryRaw`SELECT id FROM "Enrollment" WHERE id = ANY(${ids}::text[]) ORDER BY id FOR UPDATE`;
    enrollments = await readEnrollments();
  }
  const courseById = new Map(courses.map((course) => [course.id, course]));
  const existing = new Map(enrollments.map((item) => [`${item.userId}:${item.courseId}`, item]));
  result.unpublished = courses.filter((course) => course.status !== "PUBLISHED").map((course) => course.title);

  const toCreate: Prisma.EnrollmentCreateManyInput[] = [];
  const toRefresh: Array<{ userId: string; courseId: string }> = [];
  const claimed = new Map<string, string | null>();
  // A su nombre solo queda lo que alguien adelanta. Quien se asigna un curso junto con los demás sí lo debe.
  const askedBy = (userId: string) => (options.assignedById === userId && !options.ahead ? null : options.assignedById);
  const news = new Map<string, Array<{ id: string; title: string; dueAt: Date | null }>>();

  for (const [key, request] of unique) {
    const course = courseById.get(request.courseId);
    if (!course || course.status !== "PUBLISHED") {
      continue;
    }
    const current = existing.get(key);
    // Lo terminó, aunque después alguien lo haya puesto en pausa.
    const finished =
      current !== undefined && (current.status === "COMPLETED" || (current.status === "SUSPENDED" && current.completedAt !== null));
    // Quien ya tomó la capacitación de esta vuelta no la vuelve a esperar: su plazo corre desde hoy.
    const due = dueDates(course, request, trainedAt ?? (current?.trainedAt && !finished ? now : null), now);
    const trainedById = request.trainedById ?? options.assignedById;
    // Lo había empezado por su cuenta y ahora sí se lo piden: desde hoy cuenta en su cumplimiento.
    const asked = current?.assignedById === request.userId && !options.ahead && !request.resume;
    if (current && asked) {
      claimed.set(current.id, askedBy(request.userId));
    }

    if (!current) {
      toCreate.push({
        userId: request.userId,
        courseId: request.courseId,
        enrolledAt: now,
        ...due,
        trainedAt,
        trainedById: trainedAt ? trainedById : null,
        assignedById: askedBy(request.userId),
        serviceId: request.serviceId ?? null
      });
      result.created += 1;
    } else if (current.status === "SUSPENDED" && current.pauseReason === "MANUAL" && options.automatic) {
      result.already += 1;
      continue;
    } else if (current.status === "SUSPENDED" && !finished) {
      await tx.enrollment.update({
        where: { id: current.id },
        data: {
          status: "ACTIVE",
          pauseReason: null,
          ...due,
          ...(trainedAt ? { trainedAt, trainedById } : {}),
          assignedById: request.resume ? current.assignedById : askedBy(request.userId),
          serviceId: request.serviceId ?? current.serviceId
        }
      });
      toRefresh.push(request);
      result.resumed += 1;
    } else if (current.status === "SUSPENDED" && isAccredited({ ...current, status: "COMPLETED" }, now)) {
      // Ya lo había acreditado y sigue vigente: lo recupera sin volver a empezar.
      await tx.enrollment.update({ where: { id: current.id }, data: { status: "COMPLETED", pauseReason: null } });
      result.resumed += 1;
      continue;
    } else if (finished && !isAccredited(current, now)) {
      await renewEnrollment(tx, {
        enrollmentId: current.id,
        reason: "Venció y se volvió a asignar",
        closedById: options.assignedById,
        dueDays: request.dueDays,
        dueAt: request.dueAt,
        training: trainedAt ? { trainedAt, trainedById } : undefined,
        now
      });
      result.renewed += 1;
    } else {
      result.already += 1;
      // Le piden un curso que ya llevaba por su cuenta: se liga al servicio, si es de uno, y se
      // le pone plazo solo si no tenía.
      const serviceId = current.serviceId ?? request.serviceId ?? null;
      if (current.status !== "COMPLETED" && (asked || serviceId !== current.serviceId)) {
        await tx.enrollment.update({
          where: { id: current.id },
          data: { serviceId, ...(current.expiresAt || current.dueDays ? {} : due) }
        });
      }
      continue;
    }
    const mine = news.get(request.userId) ?? [];
    mine.push({ id: course.id, title: course.title, dueAt: due.expiresAt });
    news.set(request.userId, mine);
  }

  for (const assignedById of new Set(claimed.values())) {
    const ids = [...claimed].flatMap(([id, by]) => (by === assignedById ? [id] : []));
    await tx.enrollment.updateMany({ where: { id: { in: ids } }, data: { assignedById } });
  }
  if (toCreate.length > 0) {
    await tx.enrollment.createMany({ data: toCreate, skipDuplicates: true });
    // Pudo tenerlo antes: sus clases vistas siguen guardadas y tienen que contar.
    const seen = await tx.lessonProgress.findMany({
      where: { userId: { in: userIds }, completedAt: { not: null }, lesson: { courseId: { in: courseIds } } },
      select: { userId: true, lesson: { select: { courseId: true } } }
    });
    const started = new Set(seen.map((item) => `${item.userId}:${item.lesson.courseId}`));
    toRefresh.push(...toCreate.filter((item) => started.has(`${item.userId}:${item.courseId}`)));
  }
  for (const { userId, courseId } of toRefresh) {
    await refreshProgress(tx, { userId, courseId, now, activity: false });
  }
  for (const courseId of new Set(toRefresh.map((item) => item.courseId))) {
    const userIds = toRefresh.filter((item) => item.courseId === courseId).map((item) => item.userId);
    await reopenReinforcements(tx, { courseId, userIds });
  }

  if (options.notify !== false) {
    // A quienes les tocó lo mismo se les avisa juntos.
    const groups = new Map<string, { userIds: string[]; courses: Array<{ id: string; title: string; dueAt: Date | null }> }>();
    for (const [userId, items] of news) {
      const key = JSON.stringify(items.map((item) => [item.id, item.dueAt]));
      const group = groups.get(key) ?? { userIds: [], courses: items };
      group.userIds.push(userId);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      await coursesAssigned(tx, { ...group, now });
    }
  }
  return result;
}

/**
 * Cierra la vuelta actual y abre otra: hay que volver a ver el curso y presentar el
 * examen. La acreditación anterior se conserva hasta la fecha en que venza.
 */
export async function renewEnrollment(
  tx: Db,
  input: {
    enrollmentId: string;
    reason: string;
    closedById: string | null;
    dueDays?: number | null | undefined;
    dueAt?: Date | undefined;
    /** Ya tomó la capacitación en sitio de la vuelta nueva. */
    training?: { trainedAt: Date; trainedById: string | null } | undefined;
    now: Date;
  }
): Promise<void> {
  const current = await tx.enrollment.findUniqueOrThrow({
    where: { id: input.enrollmentId },
    include: { course: { select: { version: true, requiresSession: true, defaultDueDays: true } } }
  });
  await tx.enrollmentCycle.createMany({
    data: [
      {
        userId: current.userId,
        courseId: current.courseId,
        cycle: current.cycle,
        enrolledAt: current.enrolledAt,
        completedAt: current.completedAt,
        scorePercent: current.scorePercent,
        courseVersion: current.course.version,
        reason: input.reason,
        closedById: input.closedById,
        closedAt: input.now
      }
    ],
    skipDuplicates: true
  });
  await cancelReinforcements(tx, { userIds: [current.userId], courseIds: [current.courseId], now: input.now });
  // Un intento a medias de la vuelta anterior ya no cuenta para nada.
  await tx.quizAttempt.updateMany({
    where: { userId: current.userId, quiz: { courseId: current.courseId }, status: "IN_PROGRESS" },
    data: { status: "VOIDED", submittedAt: input.now }
  });
  await tx.lessonProgress.updateMany({
    where: { userId: current.userId, lesson: { courseId: current.courseId } },
    data: { completedAt: null }
  });
  await tx.enrollment.update({
    where: { id: current.id },
    data: {
      cycle: current.cycle + 1,
      status: "ACTIVE",
      pauseReason: null,
      progressPercent: 0,
      enrolledAt: input.now,
      completedAt: null,
      lastScorePercent: null,
      lastActivityAt: null,
      trainedAt: input.training?.trainedAt ?? null,
      trainedById: input.training?.trainedById ?? null,
      // Acreditaciones de antes de llevar esta cuenta: se anota la fecha en que terminó.
      accreditedAt: current.accreditedAt ?? current.completedAt,
      ...dueDates(current.course, input, input.training?.trainedAt ?? null, input.now)
    }
  });
}

/** Registra que estas personas ya tomaron la capacitación en sitio de un curso. */
export async function registerTraining(
  tx: Db,
  input: { userIds: string[]; courseId: string; trainedAt: Date; trainedById: string; now: Date }
): Promise<void> {
  const enrollments = await tx.enrollment.findMany({
    where: { courseId: input.courseId, userId: { in: input.userIds }, status: { in: ["ACTIVE", "EXPIRED"] } },
    include: { course: { select: { title: true, requiresSession: true } } }
  });
  for (const enrollment of enrollments) {
    const starts = enrollment.course.requiresSession && enrollment.trainedAt === null;
    const expiresAt =
      starts && enrollment.dueDays !== null ? deadline(input.trainedAt, enrollment.dueDays, input.now) : enrollment.expiresAt;
    await tx.enrollment.update({
      where: { id: enrollment.id },
      data: { trainedAt: input.trainedAt, trainedById: input.trainedById, expiresAt }
    });
    const progress = await refreshProgress(tx, {
      userId: enrollment.userId,
      courseId: input.courseId,
      now: input.now,
      activity: false
    });
    if (starts && !progress.newlyCompleted) {
      await trainingRegistered(tx, {
        userId: enrollment.userId,
        courseId: input.courseId,
        courseTitle: enrollment.course.title,
        dueAt: expiresAt,
        now: input.now
      });
    }
  }
}

/** Pone en pausa: deja de contar en los números y de recordarse. Lo acreditado no se toca. */
export async function pauseEnrollments(
  tx: Db,
  input: { enrollmentIds: string[]; reason: PauseReason; now: Date }
): Promise<number> {
  const open = await tx.enrollment.findMany({
    where: { id: { in: input.enrollmentIds }, status: { in: ["ACTIVE", "EXPIRED"] } },
    select: { id: true, userId: true, courseId: true }
  });
  for (const courseId of new Set(open.map((item) => item.courseId))) {
    const userIds = open.filter((item) => item.courseId === courseId).map((item) => item.userId);
    await cancelReinforcements(tx, { userIds, courseIds: [courseId], now: input.now });
  }
  const { count } = await tx.enrollment.updateMany({
    where: { id: { in: open.map((item) => item.id) } },
    data: { status: "SUSPENDED", pauseReason: input.reason }
  });
  return count;
}

/**
 * Cursos que le tocan a cada persona por estar donde está: los que son para todos, los
 * de su puesto y los de los servicios donde trabaja.
 */
export async function requiredCourses(tx: Db, userIds: string[]): Promise<Map<string, AssignmentRequest[]>> {
  const [people, forEveryone] = await Promise.all([
    tx.user.findMany({
      where: { id: { in: userIds }, status: { not: "DISABLED" }, roles: { some: { role: "STUDENT" } } },
      select: {
        id: true,
        jobProfile: { select: { name: true, courses: { select: { courseId: true } } } },
        serviceAssignments: {
          where: { endedAt: null, service: { status: "ACTIVE" } },
          select: {
            serviceId: true,
            position: true,
            service: { select: { courses: { select: { courseId: true, dueDays: true, positions: true } } } }
          }
        }
      }
    }),
    tx.course.findMany({ where: { audience: "EVERYONE", status: "PUBLISHED" }, select: { id: true } })
  ]);

  const result = new Map<string, AssignmentRequest[]>();
  for (const person of people) {
    const mine: AssignmentRequest[] = [];
    for (const assignment of person.serviceAssignments) {
      const position = assignment.position ?? person.jobProfile?.name;
      for (const item of assignment.service.courses) {
        if (courseAppliesTo(item.positions, position)) {
          mine.push({
            userId: person.id,
            courseId: item.courseId,
            dueDays: item.dueDays ?? undefined,
            serviceId: assignment.serviceId
          });
        }
      }
    }
    for (const item of person.jobProfile?.courses ?? []) {
      mine.push({ userId: person.id, courseId: item.courseId });
    }
    for (const course of forEveryone) {
      mine.push({ userId: person.id, courseId: course.id });
    }
    result.set(person.id, mine);
  }
  return result;
}

/**
 * Pone al día lo que le toca a cada persona: asigna lo que le falta y pone en pausa lo
 * que un servicio le había pedido y ya no le pide. Se llama al dar de alta a alguien,
 * moverlo de servicio, cambiarle el puesto o cambiar los cursos de un servicio.
 */
export async function syncPeople(
  tx: Db,
  input: { userIds: string[]; actorId: string | null; now: Date }
): Promise<AssignmentResult> {
  const required = await requiredCourses(tx, input.userIds);
  const result = await applyAssignments(tx, [...required.values()].flat(), {
    assignedById: input.actorId,
    automatic: true,
    now: input.now
  });

  const fromServices = await tx.enrollment.findMany({
    where: { userId: { in: input.userIds }, serviceId: { not: null } },
    select: { id: true, userId: true, courseId: true }
  });
  const orphans = fromServices
    .filter((enrollment) => !required.get(enrollment.userId)?.some((request) => request.courseId === enrollment.courseId))
    .map((enrollment) => enrollment.id);
  if (orphans.length > 0) {
    await pauseEnrollments(tx, { enrollmentIds: orphans, reason: "LEFT_SERVICE", now: input.now });
    // Las que ya estaban en pausa porque se archivó el curso: que no regresen cuando se vuelva a publicar.
    await tx.enrollment.updateMany({
      where: { id: { in: orphans }, status: "SUSPENDED", pauseReason: "COURSE_ARCHIVED" },
      data: { pauseReason: "LEFT_SERVICE" }
    });
    // Dejan de ser del servicio. Si alguien las retoma o las renueva después, no se vuelven a pausar solas.
    await tx.enrollment.updateMany({ where: { id: { in: orphans } }, data: { serviceId: null } });
  }
  return result;
}

/** Lo mismo para toda la gente de un servicio. */
export async function syncService(
  tx: Db,
  input: { serviceId: string; actorId: string | null; now: Date }
): Promise<AssignmentResult> {
  const people = await tx.serviceAssignment.findMany({
    where: { serviceId: input.serviceId, endedAt: null },
    select: { userId: true },
    distinct: ["userId"]
  });
  return syncPeople(tx, { userIds: people.map((item) => item.userId), actorId: input.actorId, now: input.now });
}

/** Al archivar un curso, quien no lo ha terminado queda en pausa. Regresa cuántas personas son. */
export async function pauseCourse(tx: Db, input: { courseId: string; now: Date }): Promise<number> {
  const open = await tx.enrollment.findMany({
    where: { courseId: input.courseId, status: { in: ["ACTIVE", "EXPIRED"] } },
    select: { id: true }
  });
  return pauseEnrollments(tx, { enrollmentIds: open.map((item) => item.id), reason: "COURSE_ARCHIVED", now: input.now });
}

/**
 * Al publicar un curso: se le asigna a quien ya le tocaba por servicio, puesto o por ser para
 * todos. Quien lo llevaba cuando se archivó lo retoma donde iba y con la fecha que tenía.
 */
export async function syncCourse(
  tx: Db,
  input: { courseId: string; actorId: string | null; now: Date }
): Promise<AssignmentResult> {
  const course = await tx.course.findUniqueOrThrow({ where: { id: input.courseId }, select: { audience: true } });
  const people = await tx.user.findMany({
    where: {
      status: { not: "DISABLED" },
      roles: { some: { role: "STUDENT" } },
      ...(course.audience === "EVERYONE"
        ? {}
        : {
            OR: [
              { jobProfile: { courses: { some: { courseId: input.courseId } } } },
              { serviceAssignments: { some: { endedAt: null, service: { courses: { some: { courseId: input.courseId } } } } } }
            ]
          })
    },
    select: { id: true }
  });
  const paused = await tx.enrollment.findMany({
    where: { courseId: input.courseId, status: "SUSPENDED", pauseReason: "COURSE_ARCHIVED" },
    select: { userId: true, expiresAt: true, dueDays: true }
  });
  const dates = new Map(paused.map((row) => [row.userId, dueAfterPause(row, input.now)]));
  const required = await requiredCourses(tx, people.map((person) => person.id));
  const requests = [
    ...[...required.values()]
      .flat()
      .filter((request) => request.courseId === input.courseId)
      .map((request) => ({ ...request, ...dates.get(request.userId) })),
    ...[...dates].map(([userId, due]) => ({ userId, courseId: input.courseId, ...due, resume: true }))
  ];
  return applyAssignments(tx, requests, { assignedById: input.actorId, automatic: true, now: input.now });
}
