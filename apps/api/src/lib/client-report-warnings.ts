/**
 * Avisos para quien prepara el reporte: lo que conviene revisar antes de mandarlo. No salen
 * en el reporte. No dan nombres ni cifras de los apartados que están apagados.
 */
import { getPrisma } from "@tsc-capacita/db";
import type { ClientReportData } from "../contract.js";
import { isAdmin, type AuthContext } from "./auth.js";
import { groupBy, type ReportFacts, type ReportPair, type ReportRequest } from "./client-report-facts.js";
import type { OrgSettings } from "./settings.js";
import { listText, percentText, plural } from "./text.js";
import { startOfLocalDay } from "./time.js";

type Input = {
  auth: AuthContext;
  request: ReportRequest;
  facts: ReportFacts;
  data: Omit<ClientReportData, "warnings">;
  /** Los temas no salen, porque con tan poca gente dirían cuánto sacó alguien. */
  topicsHidden: boolean;
  settings: OrgSettings;
  now: Date;
};

const people = (count: number) => plural(count, "colaborador", "colaboradores");
const names = (items: string[]) => listText(items, 3);

/** Si el periodo, los servicios y los cursos que se escogieron dicen lo que se espera. */
function choiceWarnings({ auth, request, facts, now }: Input): string[] {
  const { services, courses, pairs } = facts;
  const without = (kinds: string[]) =>
    services
      .filter((service) => !service.courses.some(({ course }) => course.status === "PUBLISHED" && kinds.includes(course.kind)))
      .map((service) => service.name);
  const noCourses = without(["COURSE", "SITE_ORDERS"]);
  const noOrders = without(["SITE_ORDERS"]).filter((name) => !noCourses.includes(name));
  const extra = courses.filter((course) => course.asks.length === 0).map((course) => course.title);
  const unmeasured = courses
    .filter((course) => course.asks.length > 0 && !pairs.some((pair) => pair.course === course))
    .map((course) => course.title);
  return [
    facts.people.length === 0 && "Nadie trabajó ahí en esas fechas. Revisa el periodo o la gente del servicio.",
    request.to > now && "El periodo todavía no termina: los números son los de hoy.",
    !isAdmin(auth) && !request.serviceId && "Solo abarca los servicios que llevas. Si este cliente tiene otros, no salen.",
    noCourses.length > 0 && `${names(noCourses)} no ${noCourses.length === 1 ? "pide" : "piden"} ningún curso publicado.`,
    noOrders.length > 0 && `${names(noOrders)} no ${noOrders.length === 1 ? "tiene" : "tienen"} consignas publicadas.`,
    extra.length > 0 && `Ningún servicio del reporte pide ${names(extra)}. Solo cuenta para quien lo tiene asignado.`,
    unmeasured.length > 0 && facts.people.length > 0 && `En esas fechas a nadie se le pedía ${names(unmeasured)}, así que no se cuenta.`
  ].filter((text) => text !== false);
}

/** Por qué los números pueden salir más bajos de lo que se espera. */
function peopleWarnings({ facts, settings }: Input): string[] {
  const { pairs, cutoff } = facts;
  const byPerson = groupBy(pairs, (pair) => pair.person.id);
  const assigned = ({ enrollment, accredited }: ReportPair) => accredited || (enrollment !== undefined && enrollment.status !== "SUSPENDED");
  const unfinished = facts.people.filter((person) => byPerson.get(person.id)?.some((pair) => !pair.accredited));

  const nothing = facts.people.filter((person) => !byPerson.get(person.id)?.some(assigned));
  const unassigned = pairs.filter((pair) => !assigned(pair) && !nothing.includes(pair.person)).length;
  const days = settings.deadlines.defaultDueDays;
  const recently = startOfLocalDay(cutoff, -days);
  const recent = unfinished.filter((person) => person.stays.every((stay) => stay.startedAt >= recently)).length;
  const left = unfinished.filter((person) => person.stays.every((stay) => stay.endedAt !== null)).length;
  const revoked = pairs.filter((pair) => pair.accreditation?.revoked).length;
  return [
    nothing.length > 0 && `${people(nothing.length)} sin ningún curso asignado.`,
    unassigned > 0 &&
      `Falta asignar lo que el servicio pide en ${plural(unassigned, "caso", "casos")}. Mientras tanto cuenta como no acreditado.`,
    recent > 0 && `${people(recent)} con menos de ${days} días en el servicio y cursos por terminar. Eso baja el porcentaje sin ser un atraso.`,
    left > 0 &&
      `${plural(left, "colaborador salió", "colaboradores salieron")} del servicio sin terminar sus cursos. Eso baja el porcentaje. Puedes dejar solo a quienes trabajan ahí hoy.`,
    revoked > 0 && `${plural(revoked, "acreditación no cuenta", "acreditaciones no cuentan")} porque la constancia está revocada.`
  ].filter((text) => text !== false);
}

function certificateWarnings({ request: { from, options }, facts }: Input): string[] {
  if (!options.certificates) {
    return [];
  }
  if (!options.people) {
    return ["Los folios salen junto a cada persona. Enciende la lista de colaboradores para que aparezcan."];
  }
  const valid = facts.pairs.filter((pair) => pair.accredited && pair.course.givesCertificate);
  const missing = valid.filter((pair) => !pair.hasCertificate).length;
  const before = valid.filter((pair) => pair.hasCertificate && pair.accreditation !== null && pair.accreditation.at < from).length;
  return [
    missing > 0 && `${plural(missing, "acreditación", "acreditaciones")} sin constancia emitida.`,
    before > 0 &&
      `${plural(before, "constancia vigente es", "constancias vigentes son")} de antes del periodo y no sale su folio. Para incluirlas, empieza el periodo antes.`
  ].filter((text) => text !== false);
}

/** Lo que conviene pensar dos veces antes de que lo vea el cliente. */
function contentWarnings({ request: { options }, data: { summary, plan, topics, sessions, pending }, topicsHidden }: Input): string[] {
  const { percent, light } = summary?.compliance ?? { percent: null, light: "NONE" };
  const open = pending !== null && pending.count > 0;
  const blocks = [options.summary, options.courses, options.people, options.topics, options.sessions, options.pending];
  return [
    percent !== null &&
      light === "RED" &&
      !plan &&
      `El cumplimiento sale en rojo, con ${percentText(percent)}. Escribe el plan de trabajo antes de mandarlo: qué se va a hacer y para cuándo.`,
    topicsHidden &&
      "Muy poca gente presentó examen en esas fechas, y los temas dirían cuánto sacó cada quien. Ese apartado no sale mientras las calificaciones estén apagadas.",
    options.topics && !topics && !topicsHidden && "En esas fechas nadie presentó exámenes con temas que medir. Ese apartado no sale.",
    options.sessions && !sessions && "En esas fechas no hubo capacitación en sitio en este reporte. Ese apartado no sale.",
    options.scores && "Lleva calificaciones. Confirma que el cliente deba verlas.",
    open &&
      pending.items.some((item) => item.date === null) &&
      "Hay casos en seguimiento sin fecha. Programa el refuerzo o la sesión antes de mandar el reporte.",
    open &&
      options.pendingNames &&
      (options.people
        ? "Quienes están en seguimiento salen con su nombre. Confirma que el cliente deba verlos."
        : "Quienes están en seguimiento salen sin nombre, porque la lista de colaboradores está apagada."),
    !blocks.some(Boolean) && "Todos los apartados están apagados: el reporte saldría vacío."
  ].filter((text) => text !== false);
}

/** Capacitación que se le dio a esta gente y que nadie anotó a un servicio. */
async function sessionWarnings({ request: { from, options }, facts }: Input): Promise<string[]> {
  const loose = options.sessions
    ? await getPrisma().trainingSession.count({
        where: {
          status: "DONE",
          serviceId: null,
          startsAt: { gte: from, lte: facts.cutoff },
          attendances: { some: { attended: true, userId: { in: facts.people.map((person) => person.id) } } }
        }
      })
    : 0;
  return loose > 0
    ? [`${plural(loose, "sesión de esta gente no tiene", "sesiones de esta gente no tienen")} servicio anotado y no ${loose === 1 ? "sale" : "salen"} en el reporte.`]
    : [];
}

export async function reportWarnings(input: Input): Promise<string[]> {
  return [
    ...choiceWarnings(input),
    ...peopleWarnings(input),
    ...certificateWarnings(input),
    ...contentWarnings(input),
    ...(await sessionWarnings(input))
  ];
}
