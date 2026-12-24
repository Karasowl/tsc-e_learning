/**
 * Qué dice cada correo. PERSON le habla de tú a quien le pasó y STAFF le cuenta a TSC quién,
 * qué curso y qué sigue. Los datos son los que lib/events y los anuncios dejan en `payload`.
 *
 * Las fechas van completas: un correo se puede leer dos días después, y "mañana" ya no
 * sería mañana.
 */
import type { NotificationEventType, Prisma } from "@prisma/client";
import { escapeHtml, excerpt } from "./rich-text.js";
import { listText, percentText, plural } from "./text.js";
import { formatLongDate, formatShortDate } from "./time.js";

export type EmailAudience = "PERSON" | "STAFF";

export type EmailEvent = {
  eventType: NotificationEventType;
  userId: string | null;
  courseId: string | null;
  payload: Prisma.JsonValue;
};

export type EmailText = {
  subject: string;
  heading: string;
  paragraphs: string[];
  /** Botón: qué dice y qué pantalla abre. */
  action: { label: string; path: string };
  footer: string;
};

export const EMAIL_EVENT_LABELS: Record<NotificationEventType, string> = {
  COURSE_ASSIGNED: "Curso asignado",
  DEADLINE_SOON: "Plazo por vencer",
  DEADLINE_MISSED: "Plazo vencido",
  QUIZ_PASSED: "Examen aprobado",
  QUIZ_FAILED: "Examen reprobado",
  EXAM_RELEASED: "Examen liberado",
  COURSE_COMPLETED: "Curso acreditado",
  CERTIFICATE_ISSUED: "Constancia emitida",
  CERTIFICATE_EXPIRING: "Acreditación por vencer",
  ANNOUNCEMENT_PUBLISHED: "Anuncio publicado"
};

export function emailText(event: EmailEvent, audience: EmailAudience): EmailText {
  const facts = readFacts(event);
  const body = audience === "PERSON" ? personText(event, facts) : staffText(event, facts);
  return {
    ...body,
    // Un asunto va en un solo renglón, venga como venga el nombre del curso.
    subject: excerpt(escapeHtml(body.subject), 150),
    paragraphs: [...(audience === "PERSON" ? [facts.name ? `Hola, ${facts.name}.` : "Hola."] : []), ...body.paragraphs].filter(Boolean),
    footer:
      audience === "PERSON"
        ? "Recibes este correo porque tienes una cuenta en la plataforma de capacitación de TSC. Si no quieres más, apágalos en Mi perfil."
        : "Recibes esta copia porque TSC puso tu dirección en los correos de su plataforma de capacitación. Si ya no te toca, pide a la administración que la quite."
  };
}

// ---------------------------------------------------------------------------
// Datos del suceso
// ---------------------------------------------------------------------------

type Facts = ReturnType<typeof readFacts>;

/** Lo que se guardó con el registro. */
export function payloadOf(payload: Prisma.JsonValue): Prisma.JsonObject {
  return payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
}

/** Una lista de textos guardada en el registro. Vacía si no hay. */
export function textsOf(value: Prisma.JsonValue | undefined): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** Lee lo guardado sin fiarse: los registros de antes traen menos datos y otros nombres. */
function readFacts({ payload }: EmailEvent) {
  const data = payloadOf(payload);
  const text = (key: string) => {
    const value = data[key];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  const number = (key: string) => (typeof data[key] === "number" ? data[key] : null);
  const date = (key: string) => {
    const value = new Date(text(key) ?? NaN);
    return Number.isNaN(value.getTime()) ? null : value;
  };
  const percent = (key: string) => {
    const value = number(key);
    return value === null ? null : percentText(value);
  };
  const items = Array.isArray(data.items) ? data.items.map(payloadOf) : [];
  const row = ({ personName, courseTitle, date }: Prisma.JsonObject) => {
    const what = [personName, courseTitle].filter(Boolean).join(": ");
    return typeof date === "string" ? `${what}, ${formatShortDate(new Date(date))}` : what;
  };
  return {
    name: text("personName") ?? text("studentName"),
    course: text("courseTitle"),
    courses: textsOf(data.courseTitles),
    quiz: text("quizTitle"),
    attemptId: text("attemptId"),
    certificateId: text("certificateId"),
    folio: text("folio"),
    score: percent("scorePercent"),
    passing: percent("passingScorePercent"),
    weak: textsOf(data.weakTopics),
    locked: data.locked === true,
    dueAt: date("dueAt"),
    validUntil: date("validUntil"),
    people: number("peopleCount") ?? 0,
    /** Resumen de varias personas: "Ana López: Rondines, 8 ene 2027", un renglón por persona y curso. */
    rows: items.map(row),
    announcement: text("announcementTitle") ?? "Anuncio",
    body: text("body"),
    author: text("authorName"),
    target: text("target")
  };
}

const bullets = (items: string[]) => items.map((item) => `• ${item}`).join("\n");

type Body = Omit<EmailText, "footer">;

// ---------------------------------------------------------------------------
// Para la persona
// ---------------------------------------------------------------------------

function personText({ eventType, courseId }: EmailEvent, facts: Facts): Body {
  const course = facts.course ?? "tu curso";
  // El examen se nombra por su curso. Su propio título va entre comillas, por si el curso trae varios.
  const inExam = facts.quiz ? `en "${facts.quiz}"` : `en el examen de ${course}`;
  const many = facts.courses.length > 1;
  const single = facts.courses[0] ?? course;
  const openCourse = (label: string) =>
    courseId && !many ? { label, path: `/cursos/${courseId}` } : { label: "Ver mis cursos", path: "/cursos" };
  const openResult = facts.attemptId ? { label: "Ver mi resultado", path: `/resultado/${facts.attemptId}` } : openCourse("Ver el curso");

  switch (eventType) {
    case "COURSE_ASSIGNED":
      return {
        subject: many ? `Tienes ${facts.courses.length} cursos nuevos` : `Curso nuevo: ${single}`,
        heading: many ? `Tienes ${facts.courses.length} cursos nuevos` : "Tienes un curso nuevo",
        paragraphs: many
          ? [`Te asignaron:\n${bullets(facts.courses)}`, facts.dueAt ? `La primera fecha límite es el ${formatLongDate(facts.dueAt)}.` : ""]
          : [
              `Te asignaron ${single}.`,
              facts.dueAt ? `Tienes hasta el ${formatLongDate(facts.dueAt)} para acreditarlo.` : "Ya puedes empezarlo."
            ],
        action: openCourse("Empezar el curso")
      };
    case "DEADLINE_SOON":
      return {
        subject: [
          many ? "Vencen" : "Vence",
          facts.dueAt ? ` el ${formatShortDate(facts.dueAt)}` : " pronto",
          `: ${many ? `${facts.courses.length} cursos` : single}`
        ].join(""),
        heading: "Se acerca tu fecha límite",
        paragraphs: [
          `${facts.dueAt ? `Tienes hasta el ${formatLongDate(facts.dueAt)}` : "Te queda poco tiempo"} para acreditar ${many ? `estos cursos:\n${bullets(facts.courses)}` : `${single}.`}`
        ],
        action: openCourse("Continuar el curso")
      };
    case "DEADLINE_MISSED":
      return {
        subject: `Se pasó el plazo de ${many ? `${facts.courses.length} cursos` : single}`,
        heading: "Se pasó tu fecha límite",
        paragraphs: [
          many
            ? `Ya pasó la fecha límite de estos cursos:\n${bullets(facts.courses)}`
            : `Tenías ${facts.dueAt ? `hasta el ${formatLongDate(facts.dueAt)}` : "una fecha límite"} para acreditar ${single}.`,
          `Todavía ${many ? "los" : "lo"} puedes terminar. Hazlo cuanto antes.`
        ],
        action: openCourse("Terminar el curso")
      };
    case "QUIZ_PASSED":
      return {
        subject: `Aprobaste el examen de ${course}`,
        heading: `Aprobaste el examen de ${course}`,
        paragraphs: [
          facts.score ? `Sacaste ${facts.score} ${inExam}.` : "",
          facts.weak.length > 0 ? `Para no fallar en servicio, repasa ${listText(facts.weak, 4)}.` : ""
        ],
        action: openResult
      };
    case "QUIZ_FAILED":
      return {
        subject: `No aprobaste el examen de ${course}`,
        heading: `Esta vez no aprobaste el examen de ${course}`,
        paragraphs: [
          facts.score ? `Sacaste ${facts.score} ${inExam}${facts.passing ? ` y se necesita ${facts.passing}` : ""}.` : "",
          facts.weak.length > 0 ? `Lo que hay que repasar: ${listText(facts.weak, 4)}.` : "",
          facts.locked
            ? "El examen quedó cerrado hasta que alguien de TSC lo repase contigo. Te avisaremos cuando lo puedas repetir."
            : "Repasa y vuelve a presentarlo cuando estés listo."
        ],
        action: openResult
      };
    case "EXAM_RELEASED":
      return {
        subject: `Ya puedes repetir el examen de ${course}`,
        heading: `Ya puedes repetir el examen de ${course}`,
        paragraphs: [`Tienes un intento nuevo ${inExam}.`, "Repasa lo que fallaste y preséntalo cuando estés listo."],
        action: openCourse("Ir al curso")
      };
    case "COURSE_COMPLETED":
      return {
        subject: `Acreditaste ${course}`,
        heading: `Acreditaste ${course}`,
        paragraphs: [`Completaste el curso${facts.score ? ` con ${facts.score}` : ""}. Ya quedó en tu expediente.`],
        action: openCourse("Ver el curso")
      };
    case "CERTIFICATE_ISSUED":
      return {
        subject: `Tu constancia de ${course}`,
        heading: "Tu constancia está lista",
        paragraphs: [
          `Ya puedes ver, descargar y compartir tu constancia de ${course}.`,
          facts.folio ? `Su folio es ${facts.folio}.` : ""
        ],
        action: facts.certificateId
          ? { label: "Ver mi constancia", path: `/constancias/${facts.certificateId}` }
          : { label: "Ver mis constancias", path: "/constancias" }
      };
    case "CERTIFICATE_EXPIRING":
      return {
        subject: `Renueva ${course}${facts.validUntil ? ` antes del ${formatShortDate(facts.validUntil)}` : ""}`,
        heading: "Tu acreditación está por vencer",
        paragraphs: [
          facts.validUntil
            ? `Tu acreditación de ${course} vale hasta el ${formatLongDate(facts.validUntil)}.`
            : `Tu acreditación de ${course} está por vencer.`,
          "Ya la puedes renovar. La que tienes sigue valiendo hasta su fecha."
        ],
        action: openCourse("Renovar")
      };
    case "ANNOUNCEMENT_PUBLISHED":
      return {
        subject: facts.announcement,
        heading: facts.announcement,
        paragraphs: [facts.body ?? ""],
        action: { label: "Ver mis avisos", path: "/avisos" }
      };
  }
}

// ---------------------------------------------------------------------------
// Copia para TSC
// ---------------------------------------------------------------------------

/** Tope de renglones que lib/events guarda en un resumen. */
const MAX_ROWS = 100;

function staffText({ eventType, userId }: EmailEvent, facts: Facts): Body {
  const name = facts.name ?? "Un colaborador";
  const course = facts.course ?? "un curso";
  const openPerson = userId
    ? { label: "Ver su expediente", path: `/gestion/personas/${userId}` }
    : { label: "Ver asignaciones", path: "/gestion/asignaciones" };
  const digest = (intro: string) => [
    `${intro}\n${bullets(facts.rows)}`,
    facts.rows.length >= MAX_ROWS ? "La lista completa está en la plataforma." : ""
  ];

  switch (eventType) {
    case "COURSE_ASSIGNED": {
      const what = facts.courses.length > 1 ? `${facts.courses.length} cursos` : (facts.courses[0] ?? course);
      const who = facts.people > 1 ? plural(facts.people, "persona", "personas") : name;
      return {
        subject: `Se asignó a ${who}: ${what}`,
        heading: `Se asignó a ${who}`,
        paragraphs: [bullets(facts.courses), facts.dueAt ? `La primera fecha límite es el ${formatLongDate(facts.dueAt)}.` : "Sin fecha límite."],
        action: openPerson
      };
    }
    case "DEADLINE_SOON": {
      const title = plural(facts.people, "persona tiene un plazo por vencer", "personas tienen un plazo por vencer");
      return {
        subject: title,
        heading: title,
        paragraphs: digest("Se les acerca la fecha límite y todavía no acreditan:"),
        action: { label: "Ver asignaciones", path: "/gestion/asignaciones?due=WEEK" }
      };
    }
    case "DEADLINE_MISSED": {
      const title = plural(facts.people, "persona se pasó del plazo", "personas se pasaron del plazo");
      return {
        subject: title,
        heading: title,
        paragraphs: digest("Llegó su fecha límite y no acreditaron. Todavía pueden terminar:"),
        action: { label: "Ver asignaciones", path: "/gestion/asignaciones?status=OVERDUE" }
      };
    }
    case "QUIZ_PASSED":
    case "QUIZ_FAILED": {
      const verb = eventType === "QUIZ_PASSED" ? "aprobó" : "reprobó";
      return {
        subject: `${name} ${verb} ${course}${facts.score ? `: ${facts.score}` : ""}`,
        heading: `${name} ${verb} ${course}`,
        paragraphs: [
          facts.score ? `Sacó ${facts.score}${facts.quiz ? ` en "${facts.quiz}"` : ""}.${facts.passing ? ` Se necesita ${facts.passing}.` : ""}` : "",
          facts.weak.length > 0 ? `Temas en los que falló:\n${bullets(facts.weak)}` : "",
          facts.locked ? "El examen quedó cerrado. Falta reforzarlo y liberarle otro intento." : ""
        ],
        action: openPerson
      };
    }
    case "EXAM_RELEASED":
      return {
        subject: `Examen liberado a ${name}: ${course}`,
        heading: `${name} ya puede repetir el examen de ${course}`,
        paragraphs: [`Se le abrió un intento nuevo${facts.quiz ? ` en "${facts.quiz}"` : ""}.`],
        action: openPerson
      };
    case "COURSE_COMPLETED":
      return {
        subject: `${name} acreditó ${course}${facts.score ? `: ${facts.score}` : ""}`,
        heading: `${name} acreditó ${course}`,
        paragraphs: [`Completó el curso${facts.score ? ` con ${facts.score}` : ""}. Ya quedó en su expediente.`],
        action: openPerson
      };
    case "CERTIFICATE_ISSUED":
      return {
        subject: `Constancia de ${name}: ${course}`,
        heading: `Se emitió la constancia de ${name}`,
        paragraphs: [
          `Curso: ${course}${facts.score ? `, con ${facts.score}` : ""}.`,
          facts.folio ? `Su folio es ${facts.folio}.` : "",
          "Ya se puede imprimir y firmar."
        ],
        action: openPerson
      };
    case "CERTIFICATE_EXPIRING": {
      const title = `A ${plural(facts.people, "persona se le vence una acreditación", "personas se les vence una acreditación")}`;
      return {
        subject: title,
        heading: title,
        paragraphs: digest("Ya pueden renovar. La que tienen sigue valiendo hasta su fecha:"),
        action: { label: "Ver asignaciones", path: "/gestion/asignaciones?due=EXPIRING" }
      };
    }
    case "ANNOUNCEMENT_PUBLISHED":
      return {
        subject: `Anuncio publicado: ${facts.announcement}`,
        heading: facts.announcement,
        paragraphs: [
          [
            `${facts.author ?? "Alguien de TSC"} publicó este anuncio${facts.target ? ` para ${facts.target}` : ""}.`,
            facts.people > 0 ? ` Le llegó a ${plural(facts.people, "persona", "personas")}.` : ""
          ].join(""),
          facts.body ?? ""
        ],
        action: { label: "Ver anuncios", path: "/gestion/avisos" }
      };
  }
}
