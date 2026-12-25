/**
 * Lo que TSC le cuenta a un cliente. Se arma una vez, con los datos de ese momento, y así
 * se guarda: el PDF, el Excel y el mensaje salen de aquí y no de la base.
 *
 * Lo que alguien apaga ni siquiera entra en los datos, así que no puede salir en ningún
 * lado. Nunca llevan correo, celular, número de intentos ni notas internas.
 */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { ClientReportData, ClientReportOptions } from "../contract.js";
import type { AuthContext } from "./auth.js";
import {
  groupBy,
  reportFacts,
  type ReportCertificate,
  type ReportFacts,
  type ReportPair,
  type ReportRequest
} from "./client-report-facts.js";
import { followUps } from "./client-report-pending.js";
import { scopeText, verdictText } from "./client-report-text.js";
import { reportWarnings } from "./client-report-warnings.js";
import { toCompliance } from "./compliance.js";
import { readSnapshot } from "./issue-certificate.js";
import { getSettings, type OrgSettings } from "./settings.js";
import { listText } from "./text.js";
import { topicsOf } from "./topics.js";
import { iso, isoOrNull, numberOrNull } from "./views.js";

type Light = OrgSettings["light"];

const oneDecimal = (value: number) => Math.floor(value * 10 + 1e-9) / 10;

const complianceOf = (pairs: ReportPair[], light: Light) =>
  toCompliance({ assigned: pairs.length, accredited: pairs.filter((pair) => pair.accredited).length }, light);

/**
 * Promedio de las calificaciones con las que acreditaron. Un examen reprobado no entra:
 * diría por otro lado quién está por reforzar.
 */
function averageOf(pairs: ReportPair[]): number | null {
  const scores = pairs.flatMap(({ accredited, accreditation }) =>
    accredited && accreditation?.scorePercent != null ? [accreditation.scorePercent] : []
  );
  return scores.length > 0 ? oneDecimal(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null;
}

function summaryBlock({ people, pairs }: ReportFacts, light: Light, planned: boolean): ClientReportData["summary"] {
  const compliance = complianceOf(pairs, light);
  const certificates = pairs.flatMap((pair) => pair.certificates);
  return {
    people: people.length,
    compliance,
    certificates: certificates.length,
    hours: oneDecimal(certificates.reduce((sum, item) => sum + (readSnapshot(item.snapshot)?.hours ?? 0), 0)),
    verdict: verdictText(compliance, light.green, planned)
  };
}

function courseBlock({ courses, pairs }: ReportFacts, withScores: boolean, light: Light): ClientReportData["courses"] {
  const byCourse = groupBy(pairs, (pair) => pair.course.id);
  return courses.flatMap(({ id, title, kind }) => {
    const mine = byCourse.get(id);
    return mine ? [{ title, kind, compliance: complianceOf(mine, light), averageScore: withScores ? averageOf(mine) : null }] : [];
  });
}

function certificateItem(item: ReportCertificate, courseTitle: string, withScores: boolean) {
  // Lo que dice el papel, que es lo que el cliente va a comprobar.
  const snapshot = readSnapshot(item.snapshot);
  return {
    courseTitle: snapshot?.courseTitle ?? courseTitle,
    folio: item.folio,
    issuedAt: iso(item.issuedAt),
    validUntil: isoOrNull(item.validUntil),
    scorePercent: withScores ? (numberOrNull(item.scorePercent) ?? snapshot?.scorePercent ?? null) : null
  };
}

function peopleBlock({ people, pairs }: ReportFacts, options: ClientReportOptions): ClientReportData["people"] {
  const byPerson = groupBy(pairs, (pair) => pair.person.id);
  return people.map(({ id, name, stays }) => {
    const mine = byPerson.get(id) ?? [];
    const accredited = mine.filter((pair) => pair.accredited).length;
    return {
      name,
      jobTitle: stays[0]?.title ?? null,
      serviceName: listText(stays.map((stay) => stay.serviceName)),
      ...(options.pendingNames
        ? { accredited, required: mine.length, ready: mine.length > 0 && accredited === mine.length }
        : { accredited: null, required: null, ready: null }),
      averageScore: options.scores ? averageOf(mine) : null,
      certificates: options.certificates
        ? mine.flatMap(({ course, certificates }) => certificates.map((item) => certificateItem(item, course.title, options.scores)))
        : []
    };
  });
}

/** Las que se dieron en estos servicios. Las de otro pueden ser de otro cliente y no van aquí. */
async function sessionBlock({ services, cutoff }: ReportFacts, { from, courseIds }: ReportRequest): Promise<ClientReportData["sessions"]> {
  const sessions = await getPrisma().trainingSession.findMany({
    where: {
      status: "DONE",
      serviceId: { in: services.map((service) => service.id) },
      startsAt: { gte: from, lte: cutoff },
      ...(courseIds.length > 0 ? { courseId: { in: courseIds } } : {})
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    select: {
      title: true,
      startsAt: true,
      place: true,
      topics: true,
      instructor: { select: { displayName: true } },
      _count: { select: { attendances: { where: { attended: true } } } }
    }
  });
  return sessions.map(({ title, startsAt, place, topics, instructor, _count }) => ({
    title,
    startsAt: iso(startsAt),
    place,
    instructorName: instructor?.displayName ?? null,
    topics,
    attended: _count.attendances
  }));
}

/** Con las calificaciones apagadas y menos personas que estas, los temas dirían cuánto sacó alguien. */
const ENOUGH_PEOPLE = 3;

async function hidesTopics({ scores }: ClientReportOptions, where: Prisma.QuizAttemptWhereInput): Promise<boolean> {
  if (scores) {
    return false;
  }
  const examined = await getPrisma().quizAttempt.findMany({
    where: { AND: [where, { status: { in: ["PASSED", "FAILED"] }, preview: false }] },
    distinct: ["userId"],
    select: { userId: true },
    take: ENOUGH_PEOPLE
  });
  return examined.length > 0 && examined.length < ENOUGH_PEOPLE;
}

/** Un apartado sin nada que contar se quita: al cliente no le dice nada y a TSC no le ayuda. */
const orNothing = <Item>(items: Item[] | null) => (items && items.length > 0 ? items : null);

export async function buildClientReport(
  auth: AuthContext,
  request: ReportRequest,
  now: Date
): Promise<{ clientId: string | null; data: ClientReportData }> {
  const [facts, settings] = await Promise.all([reportFacts(auth, request, now), getSettings()]);
  const { options, from, to } = request;
  const { services, people, courses, pairs, cutoff, partial } = facts;
  const { light } = settings;
  const client = services[0]?.client ?? null;
  const serviceNames = services.map((service) => service.name);

  const exams = {
    userId: { in: people.map((person) => person.id) },
    quiz: { courseId: { in: courses.map((course) => course.id) } },
    submittedAt: { gte: from, lte: cutoff }
  };
  const topicsHidden = options.topics && (await hidesTopics(options, exams));
  const [topics, sessions, pending] = await Promise.all([
    options.topics && !topicsHidden ? topicsOf(exams) : null,
    options.sessions ? sessionBlock(facts, request) : null,
    // Con la lista de personas apagada no sale ningún nombre, tampoco aquí.
    options.pending ? followUps(facts, options.pendingNames && options.people, now) : null
  ]);

  const data: Omit<ClientReportData, "warnings"> = {
    title: request.title,
    clientName: client?.name ?? null,
    serviceNames,
    from: iso(from),
    to: iso(to),
    generatedAt: iso(now),
    intro: request.intro,
    plan: request.plan,
    summary: options.summary ? summaryBlock(facts, light, request.plan !== null) : null,
    courses: options.courses ? courseBlock(facts, options.scores, light) : null,
    people: options.people ? peopleBlock(facts, options) : null,
    topics: orNothing(topics),
    sessions: orNothing(sessions),
    pending,
    scopeNote: scopeText({
      people: people.length,
      serviceNames,
      courses: new Set(pairs.map((pair) => pair.course.id)).size,
      partial,
      from,
      to,
      cutoff,
      activeOnly: options.activeOnly
    })
  };
  const warnings = await reportWarnings({ auth, request, facts, data, topicsHidden, settings, now });
  return { clientId: client?.id ?? null, data: { ...data, warnings } };
}
