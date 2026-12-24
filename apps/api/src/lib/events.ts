/**
 * Lo que pasa en la plataforma y a quién se le avisa. Cada función deja los avisos de
 * la app (y del teléfono) y pone en cola los correos. Se llaman dentro de la misma
 * transacción que hizo el cambio: si el cambio no se guarda, el aviso tampoco sale.
 *
 * Correos: la persona recibe el suyo si tiene correo y no los apagó. El personal
 * recibe copia solo si hay una regla de correo encendida para ese evento, en un
 * mensaje aparte, para que nadie vea la dirección de los demás.
 */
import type { NotificationEventType, Prisma } from "@prisma/client";
import { notify, readNoticePrefs, staffToNotify, type Db } from "./notify.js";
import { listText, percentText, plural, sentence } from "./text.js";
import { formatDateTime, formatLongDate } from "./time.js";

export type TopicScore = { topic: string; correct: number; total: number; percent: number };

type EmailPayload = Record<string, Prisma.InputJsonValue | null>;

/** Correo a cada persona a la que le pasó. Uno por persona, nadie ve a los demás. */
async function queuePersonEmails(
  client: Db,
  input: { eventType: NotificationEventType; userIds: string[]; courseId: string | null; payload: EmailPayload }
): Promise<void> {
  const people = await client.user.findMany({
    where: {
      id: { in: input.userIds },
      // Quien no ha activado su cuenta ya recibió su enlace, y con él llega a sus cursos.
      status: input.eventType === "COURSE_ASSIGNED" ? "ACTIVE" : { not: "DISABLED" }
    },
    select: { id: true, email: true, displayName: true, notificationPrefs: true }
  });
  await client.notificationLog.createMany({
    data: people
      .filter((person) => readNoticePrefs(person.notificationPrefs).email)
      .map((person) => {
        // Sin un correo real no hay a quién mandarlo, pero queda registrado que pasó.
        const email = person.email?.trim().toLowerCase();
        const deliverable = Boolean(email?.includes("@"));
        return {
          eventType: input.eventType,
          userId: person.id,
          courseId: input.courseId,
          payload: { ...input.payload, personName: person.displayName, audience: "PERSON" },
          sentTo: deliverable ? [email!] : [],
          status: deliverable ? "PENDING" : "SKIPPED"
        };
      })
  });
}

/** Copia para TSC, según las reglas de correo encendidas para ese evento. */
export async function queueStaffEmail(
  client: Db,
  input: { eventType: NotificationEventType; userId: string | null; courseId: string | null; payload: EmailPayload }
): Promise<void> {
  const rules = await client.notificationRule.findMany({ where: { eventType: input.eventType, enabled: true } });
  const copied = new Set<string>();
  for (const rule of rules) {
    const recipients = [...new Set(rule.recipients.map((value) => value.trim().toLowerCase()))].filter(
      (value) => value.includes("@") && !copied.has(value)
    );
    if (recipients.length === 0) {
      continue;
    }
    recipients.forEach((value) => copied.add(value));
    await client.notificationLog.create({
      data: {
        eventType: input.eventType,
        userId: input.userId,
        courseId: input.courseId,
        payload: { ...input.payload, audience: "STAFF", ruleId: rule.id },
        sentTo: recipients,
        status: "PENDING"
      }
    });
  }
}

/**
 * Los dos correos de algo que le pasó a una persona. `payload.audience` dice para
 * quién se redacta: PERSON le habla a ella y STAFF le cuenta a TSC lo que pasó.
 */
async function queueEmails(
  client: Db,
  input: {
    eventType: NotificationEventType;
    userId: string;
    courseId: string | null;
    payload: EmailPayload;
    /** Falso cuando a la persona ya se le manda otro correo por lo mismo. */
    toPerson?: boolean;
  }
): Promise<void> {
  if (input.toPerson !== false) {
    await queuePersonEmails(client, { ...input, userIds: [input.userId] });
  }
  await queueStaffEmail(client, {
    ...input,
    payload: { ...input.payload, personName: await personName(client, input.userId) }
  });
}

async function personName(client: Db, userId: string): Promise<string> {
  const person = await client.user.findUnique({ where: { id: userId }, select: { displayName: true } });
  return person?.displayName ?? "Un colaborador";
}

/** Temas que la persona no contestó completos, del más flojo al mejor. */
export function weakTopics(topics: TopicScore[]): TopicScore[] {
  return topics.filter((topic) => topic.correct < topic.total).sort((a, b) => a.percent - b.percent);
}

/** A estas personas les asignaron los mismos cursos. Un solo aviso aunque sean varios. */
export async function coursesAssigned(
  client: Db,
  input: { userIds: string[]; courses: Array<{ id: string; title: string; dueAt: Date | null }>; now: Date }
): Promise<void> {
  const [first] = input.courses;
  if (!first || input.userIds.length === 0) {
    return;
  }
  const many = input.courses.length > 1;
  const titles = input.courses.map((course) => course.title);
  const dates = input.courses.map((course) => course.dueAt).filter((date): date is Date => date !== null);
  const nearest = dates.length > 0 ? new Date(Math.min(...dates.map((date) => date.getTime()))) : null;
  const until = nearest ? ` Tienes hasta el ${formatLongDate(nearest)}.` : "";

  await notify(client, {
    userIds: input.userIds,
    kind: "ENROLLMENT",
    title: many ? `Tienes ${input.courses.length} cursos nuevos` : `Curso nuevo: ${first.title}`,
    body: many ? `${listText(titles, 4)}.${until}` : `Ya puedes empezarlo.${until}`,
    href: many ? "/cursos" : `/cursos/${first.id}`,
    push: true,
    now: input.now
  });
  const courseId = many ? null : first.id;
  const payload = { courseTitles: titles, dueAt: nearest ? nearest.toISOString() : null };
  await queuePersonEmails(client, { eventType: "COURSE_ASSIGNED", userIds: input.userIds, courseId, payload });
  await queueStaffEmail(client, {
    eventType: "COURSE_ASSIGNED",
    userId: input.userIds.length === 1 ? input.userIds[0]! : null,
    courseId,
    payload: {
      ...payload,
      peopleCount: input.userIds.length,
      ...(input.userIds.length === 1 ? { personName: await personName(client, input.userIds[0]!) } : {})
    }
  });
}

/** Se registró su capacitación en sitio: el examen ya se puede presentar. */
export async function trainingRegistered(
  client: Db,
  input: { userId: string; courseId: string; courseTitle: string; dueAt: Date | null; now: Date }
): Promise<void> {
  await notify(client, {
    userIds: [input.userId],
    kind: "ENROLLMENT",
    title: `Ya puedes acreditar ${input.courseTitle}`,
    body: input.dueAt
      ? `Quedó registrada tu capacitación. Presenta el examen antes del ${formatLongDate(input.dueAt)}.`
      : "Quedó registrada tu capacitación. Presenta el examen cuando estés listo.",
    href: `/cursos/${input.courseId}`,
    push: true,
    now: input.now
  });
}

/** Se calificó un examen. */
export async function examGraded(
  client: Db,
  input: {
    attemptId: string;
    userId: string;
    courseId: string;
    courseTitle: string;
    quizTitle: string;
    passed: boolean;
    scorePercent: number;
    passingPercent: number;
    topics: TopicScore[];
    /** Refuerzo que se abrió, si el examen quedó cerrado. */
    reinforcementId: string | null;
    /** Con esta calificación completó el curso: de eso ya se le avisa aparte. */
    completedCourse: boolean;
    /** Se calificó solo (se acabó el tiempo con el teléfono apagado). */
    automatic: boolean;
    now: Date;
  }
): Promise<void> {
  const weak = weakTopics(input.topics).map((topic) => topic.topic);

  // Quien está frente a la pantalla ya ve su resultado. Se le avisa cuando se calificó solo.
  if (input.automatic) {
    await notify(client, {
      userIds: [input.userId],
      kind: "EXAM",
      title: input.passed ? `Aprobaste el examen de ${input.courseTitle}` : `Resultado de tu examen de ${input.courseTitle}`,
      body: `Se acabó el tiempo y se calificó lo que alcanzaste a contestar: ${percentText(input.scorePercent)}.`,
      href: `/resultado/${input.attemptId}`,
      push: true,
      now: input.now
    });
  }

  if (!input.passed) {
    const [name, staff] = await Promise.all([
      personName(client, input.userId),
      staffToNotify(client, { courseId: input.courseId, personId: input.userId, permission: "TRAINING_RELEASE" })
    ]);
    await notify(client, {
      userIds: staff.filter((id) => id !== input.userId),
      kind: "REINFORCEMENT",
      title: `${name} reprobó ${input.courseTitle}`,
      body: [
        `Sacó ${percentText(input.scorePercent)} y se necesita ${percentText(input.passingPercent)}.`,
        weak.length > 0 ? `Falló en ${listText(weak, 4)}.` : "",
        input.reinforcementId ? "El examen quedó cerrado hasta que se le refuerce." : ""
      ]
        .filter(Boolean)
        .join(" "),
      href: input.reinforcementId ? `/gestion/refuerzos/${input.reinforcementId}` : `/gestion/personas/${input.userId}`,
      push: true,
      now: input.now
    });
  }

  await queueEmails(client, {
    eventType: input.passed ? "QUIZ_PASSED" : "QUIZ_FAILED",
    userId: input.userId,
    courseId: input.courseId,
    toPerson: !input.completedCourse,
    payload: {
      attemptId: input.attemptId,
      quizTitle: input.quizTitle,
      courseTitle: input.courseTitle,
      scorePercent: input.scorePercent,
      passingScorePercent: input.passingPercent,
      weakTopics: weak,
      locked: input.reinforcementId !== null
    }
  });
}

/** Completó un curso y quedó acreditado, con o sin constancia. */
export async function courseAccredited(
  client: Db,
  input: {
    userId: string;
    courseId: string;
    courseTitle: string;
    scorePercent: number | null;
    certificate: { id: string; folio: string; verificationCode: string } | null;
    now: Date;
  }
): Promise<void> {
  const [name, staff] = await Promise.all([
    personName(client, input.userId),
    staffToNotify(client, { courseId: input.courseId, personId: input.userId, permission: "PEOPLE_VIEW" })
  ]);

  await notify(client, {
    userIds: [input.userId],
    kind: "CERTIFICATE",
    title: `Acreditaste ${input.courseTitle}`,
    body: input.certificate ? "Tu constancia ya está lista para verla y compartirla." : "Quedó registrado en tu expediente.",
    href: input.certificate ? `/constancias/${input.certificate.id}` : `/cursos/${input.courseId}`,
    now: input.now
  });
  // Solo dentro de la app: las buenas noticias no interrumpen a nadie.
  await notify(client, {
    userIds: staff.filter((id) => id !== input.userId),
    kind: "CERTIFICATE",
    title: `${name} acreditó ${input.courseTitle}`,
    body: [
      input.scorePercent === null ? "" : `Sacó ${percentText(input.scorePercent)}.`,
      input.certificate ? `Constancia ${input.certificate.folio}, lista para imprimir y firmar.` : ""
    ]
      .filter(Boolean)
      .join(" "),
    href: `/gestion/personas/${input.userId}`,
    now: input.now
  });

  await queueEmails(client, {
    eventType: "COURSE_COMPLETED",
    userId: input.userId,
    courseId: input.courseId,
    toPerson: input.certificate === null,
    payload: { courseTitle: input.courseTitle, scorePercent: input.scorePercent }
  });
  if (input.certificate) {
    await queueEmails(client, {
      eventType: "CERTIFICATE_ISSUED",
      userId: input.userId,
      courseId: input.courseId,
      payload: {
        certificateId: input.certificate.id,
        folio: input.certificate.folio,
        verificationCode: input.certificate.verificationCode,
        courseTitle: input.courseTitle,
        scorePercent: input.scorePercent
      }
    });
  }
}

/** Alguien emitió una constancia a mano, sin que la persona estuviera terminando un curso. */
export async function certificateIssued(
  client: Db,
  input: {
    userId: string;
    courseId: string;
    courseTitle: string;
    certificate: { id: string; folio: string; verificationCode: string };
    now: Date;
  }
): Promise<void> {
  await notify(client, {
    userIds: [input.userId],
    kind: "CERTIFICATE",
    title: `Constancia nueva: ${input.courseTitle}`,
    body: "Ya la puedes ver y compartir.",
    href: `/constancias/${input.certificate.id}`,
    push: true,
    now: input.now
  });
  await queueEmails(client, {
    eventType: "CERTIFICATE_ISSUED",
    userId: input.userId,
    courseId: input.courseId,
    payload: {
      certificateId: input.certificate.id,
      folio: input.certificate.folio,
      verificationCode: input.certificate.verificationCode,
      courseTitle: input.courseTitle
    }
  });
}

/** Le revocaron una constancia. Se le dice por qué, para que no se entere cuando un cliente la compruebe. */
export async function certificateRevoked(
  client: Db,
  input: { userId: string; courseTitle: string; reason: string; certificate: { id: string; folio: string }; now: Date }
): Promise<void> {
  await notify(client, {
    userIds: [input.userId],
    kind: "CERTIFICATE",
    title: `Tu constancia de ${input.courseTitle} ya no vale`,
    body: `Se revocó la del folio ${input.certificate.folio}. Motivo: ${sentence(input.reason)}`,
    href: `/constancias/${input.certificate.id}`,
    push: true,
    now: input.now
  });
}

/** Lo reforzaron y se le abrió otro intento. */
export async function examReleased(
  client: Db,
  input: { userId: string; courseId: string; courseTitle: string; quizTitle: string; now: Date }
): Promise<void> {
  await notify(client, {
    userIds: [input.userId],
    kind: "EXAM",
    title: `Ya puedes repetir el examen de ${input.courseTitle}`,
    body: "Se abrió un intento nuevo. Repasa lo que falló y preséntalo cuando estés listo.",
    href: `/cursos/${input.courseId}`,
    push: true,
    now: input.now
  });
  await queueEmails(client, {
    eventType: "EXAM_RELEASED",
    userId: input.userId,
    courseId: input.courseId,
    payload: { quizTitle: input.quizTitle, courseTitle: input.courseTitle }
  });
}

export type DeadlineItem = { userId: string; courseId: string; courseTitle: string; dueAt: Date };

/** Se acerca la fecha límite. Un solo aviso por persona aunque le venzan varios cursos. */
export async function deadlineSoon(client: Db, input: { items: DeadlineItem[]; daysLeft: number; now: Date }): Promise<void> {
  const when = input.daysLeft <= 0 ? "Hoy" : input.daysLeft === 1 ? "Mañana" : `En ${input.daysLeft} días`;
  for (const [userId, items] of groupBy(input.items, (item) => item.userId)) {
    const [first] = items;
    const titles = items.map((item) => item.courseTitle);
    const many = items.length > 1;
    await notify(client, {
      userIds: [userId],
      kind: "DEADLINE",
      title: many ? `${when} se vence el plazo de ${items.length} cursos` : `${when} se vence el plazo de ${first!.courseTitle}`,
      body: many ? `${listText(titles, 4)}.` : `Tienes hasta el ${formatLongDate(first!.dueAt)} para acreditarlo.`,
      href: many ? "/cursos" : `/cursos/${first!.courseId}`,
      push: true,
      now: input.now
    });
    await queuePersonEmails(client, {
      eventType: "DEADLINE_SOON",
      userIds: [userId],
      courseId: many ? null : first!.courseId,
      payload: { courseTitles: titles, dueAt: first!.dueAt.toISOString(), daysLeft: input.daysLeft }
    });
  }
  await staffDigest(client, {
    items: input.items.map((item) => ({ ...item, date: item.dueAt })),
    eventType: "DEADLINE_SOON",
    now: input.now
  });
}

/** Se les pasó la fecha sin acreditar. Pueden terminar, pero TSC se entera. */
export async function deadlinesMissed(client: Db, input: { items: DeadlineItem[]; now: Date }): Promise<void> {
  for (const [userId, items] of groupBy(input.items, (item) => item.userId)) {
    const [first] = items;
    const titles = items.map((item) => item.courseTitle);
    const many = items.length > 1;
    await notify(client, {
      userIds: [userId],
      kind: "DEADLINE",
      title: many ? `Se pasó el plazo de ${items.length} cursos` : `Se pasó el plazo de ${first!.courseTitle}`,
      body: "Todavía lo puedes terminar. Hazlo cuanto antes.",
      href: many ? "/cursos" : `/cursos/${first!.courseId}`,
      push: true,
      now: input.now
    });
    await queuePersonEmails(client, {
      eventType: "DEADLINE_MISSED",
      userIds: [userId],
      courseId: many ? null : first!.courseId,
      payload: { courseTitles: titles, dueAt: first!.dueAt.toISOString() }
    });
  }
  await staffDigest(client, {
    items: input.items.map((item) => ({ ...item, date: item.dueAt })),
    eventType: "DEADLINE_MISSED",
    notice: {
      kind: "DEADLINE",
      title: (count) => `${plural(count, "persona se pasó", "personas se pasaron")} del plazo`,
      href: "/gestion/asignaciones?status=OVERDUE"
    },
    now: input.now
  });
}

/** Acreditaciones a las que les queda poco. La persona ya puede renovar. */
export async function accreditationsExpiring(
  client: Db,
  input: { items: Array<Omit<DeadlineItem, "dueAt"> & { validUntil: Date }>; now: Date }
): Promise<void> {
  for (const item of input.items) {
    await notify(client, {
      userIds: [item.userId],
      kind: "CERTIFICATE",
      title: `Tu acreditación de ${item.courseTitle} está por vencer`,
      body: `Vale hasta el ${formatLongDate(item.validUntil)}. Ya la puedes renovar.`,
      href: `/cursos/${item.courseId}`,
      push: true,
      now: input.now
    });
    await queuePersonEmails(client, {
      eventType: "CERTIFICATE_EXPIRING",
      userIds: [item.userId],
      courseId: item.courseId,
      payload: { courseTitle: item.courseTitle, validUntil: item.validUntil.toISOString() }
    });
  }
  await staffDigest(client, {
    items: input.items.map((item) => ({ ...item, date: item.validUntil })),
    eventType: "CERTIFICATE_EXPIRING",
    notice: {
      kind: "CERTIFICATE",
      title: (count) => `A ${plural(count, "persona se le vence", "personas se les vence")} una acreditación`,
      href: "/gestion/asignaciones?due=EXPIRING"
    },
    now: input.now
  });
}

/** Capacitación en sitio o por videollamada: se programó, cambió o ya no se hace. */
export async function sessionChanged(
  client: Db,
  input: {
    change: "SCHEDULED" | "MOVED" | "CANCELLED";
    userIds: string[];
    title: string;
    startsAt: Date;
    place: string | null;
    now: Date;
  }
): Promise<void> {
  const when = `${formatDateTime(input.startsAt)}${input.place ? `, en ${input.place}` : ""}`;
  await notify(client, {
    userIds: input.userIds,
    kind: "SESSION",
    ...{
      SCHEDULED: { title: `Tienes capacitación: ${input.title}`, body: sentence(`Es el ${when}`) },
      MOVED: { title: `Cambió tu capacitación: ${input.title}`, body: sentence(`Ahora es el ${when}`) },
      CANCELLED: { title: `Se canceló: ${input.title}`, body: `${sentence(`Ya no será el ${when}`)} Te avisaremos la nueva fecha.` }
    }[input.change],
    href: "/inicio",
    push: true,
    now: input.now
  });
}

/**
 * Para el personal: un solo aviso con todo lo del día que le toca a cada quien, y un solo
 * correo de copia, en vez de uno por colaborador.
 */
async function staffDigest(
  client: Db,
  input: {
    items: Array<{ userId: string; courseId: string; courseTitle: string; date: Date }>;
    eventType: NotificationEventType;
    notice?: { kind: "DEADLINE" | "CERTIFICATE"; title: (people: number) => string; href: string };
    now: Date;
  }
): Promise<void> {
  if (input.items.length === 0) {
    return;
  }
  const people = await client.user.findMany({
    where: { id: { in: input.items.map((item) => item.userId) } },
    select: { id: true, displayName: true }
  });
  const nameOf = new Map(people.map((person) => [person.id, person.displayName]));

  if (input.notice) {
    const mine = new Map<string, Set<string>>();
    for (const item of input.items) {
      const staff = await staffToNotify(client, {
        courseId: item.courseId,
        personId: item.userId,
        permission: "ASSIGNMENTS_MANAGE"
      });
      for (const staffId of staff) {
        if (staffId !== item.userId) {
          mine.set(staffId, (mine.get(staffId) ?? new Set()).add(item.userId));
        }
      }
    }
    for (const [staffId, userIds] of mine) {
      await notify(client, {
        userIds: [staffId],
        kind: input.notice.kind,
        title: input.notice.title(userIds.size),
        body: `${listText([...userIds].map((id) => nameOf.get(id) ?? "Un colaborador"), 3)}.`,
        href: input.notice.href,
        push: true,
        now: input.now
      });
    }
  }

  await queueStaffEmail(client, {
    eventType: input.eventType,
    userId: null,
    courseId: null,
    payload: {
      items: input.items.slice(0, 100).map((item) => ({
        personName: nameOf.get(item.userId) ?? "Un colaborador",
        courseTitle: item.courseTitle,
        date: item.date.toISOString()
      })),
      peopleCount: people.length
    }
  });
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  }
  return groups;
}
