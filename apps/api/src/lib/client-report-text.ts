/**
 * Las frases del reporte para clientes. Dicen solo lo que está en los datos: nada de
 * "todos capacitados" si no es cierto, ni una pista de lo que alguien apagó.
 */
import type { ClientReportData, Compliance } from "../contract.js";
import { listText, percentText, plural } from "./text.js";
import { formatLongDate, localDayKey, localParts } from "./time.js";

/** "del 1 al 30 de noviembre de 2026", sin repetir el mes ni el año si son los mismos. */
export function periodText(from: Date, to: Date): string {
  const [start, end] = [localParts(from), localParts(to)];
  if (localDayKey(from) === localDayKey(to)) {
    return `el ${formatLongDate(to)}`;
  }
  if (start.year !== end.year) {
    return `del ${formatLongDate(from)} al ${formatLongDate(to)}`;
  }
  const first = start.month === end.month ? String(start.day) : formatLongDate(from).replace(` de ${start.year}`, "");
  return `del ${first} al ${formatLongDate(to)}`;
}

/** Lo que significa el semáforo: en regla, por corregir con aviso o plan formal. `planned`: el plan va escrito en el reporte. */
export function verdictText({ percent, light }: Compliance, target: number, planned: boolean): string {
  if (percent === null) {
    return "En este periodo todavía no hay capacitación requerida que medir.";
  }
  if (percent === 100) {
    return "En regla. Toda la capacitación requerida está acreditada y vigente.";
  }
  const current = `El ${percentText(percent)} de la capacitación requerida está acreditada y vigente.`;
  if (light === "GREEN") {
    return `En regla. ${current}`;
  }
  const meaning = planned
    ? "Con plan de trabajo."
    : light === "YELLOW"
      ? "Por corregir, con aviso."
      : "Requiere un plan formal de capacitación.";
  return `${meaning} ${current} El nivel que buscamos es ${percentText(target)}${target < 100 ? " o más" : ""}.`;
}

/** Qué personas, cursos y fechas abarca, y cómo se cuenta. */
export function scopeText(input: {
  people: number;
  serviceNames: string[];
  courses: number;
  /** Se escogieron algunos y los servicios piden más. */
  partial: boolean;
  from: Date;
  to: Date;
  cutoff: Date;
  activeOnly: boolean;
}): string {
  const people = plural(input.people, "colaborador", "colaboradores");
  const courses = `${plural(input.courses, "curso", "cursos")}${input.partial ? ", no todos los que se piden ahí" : ""}`;
  return [
    `Este reporte abarca a ${people} de ${listText(input.serviceNames, 6)} y ${courses}, ${periodText(input.from, input.to)}.`,
    input.activeOnly ? "Solo cuenta a quien trabaja ahí hoy" : "Cuenta también a quien salió en ese tiempo",
    `y toma como acreditado lo que estaba vigente el ${formatLongDate(input.cutoff)}.`
  ].join(" ");
}

/** Quienes todavía llevan cursos y van a tiempo: explica lo que falta para el 100 % sin presentarlo como un problema. */
export function onTimeText(pending: ClientReportData["pending"]): string | null {
  const { people, courses } = pending?.onTime ?? { people: 0, courses: 0 };
  return people > 0
    ? `${plural(people, "colaborador está terminando", "colaboradores están terminando")} ${plural(courses, "curso", "cursos")} dentro de su plazo.`
    : null;
}

const MESSAGE_MAX = 600;

/** La versión corta, para mandar por mensaje junto con el reporte. */
export function messageText(data: ClientReportData): string {
  const { clientName, serviceNames, summary, sessions, pending } = data;
  const place =
    clientName && serviceNames.length > 1
      ? `${clientName}, ${plural(serviceNames.length, "servicio", "servicios")}`
      : listText(serviceNames, 3);
  // Un caso sin programar todavía no tiene plan, y el mensaje no lo promete.
  const planned = pending?.items.every((item) => item.date !== null) ? ", con su plan" : "";
  const lines = [
    data.title,
    `${place}, ${periodText(new Date(data.from), new Date(data.to))}.`,
    "",
    summary?.verdict,
    summary &&
      `${[
        plural(summary.people, "colaborador", "colaboradores"),
        ...(summary.certificates > 0 ? [plural(summary.certificates, "constancia emitida", "constancias emitidas")] : [])
      ].join(" y ")} en el periodo.`,
    sessions?.length ? `Capacitación en sitio: ${plural(sessions.length, "sesión", "sesiones")}.` : null,
    pending?.count ? `En seguimiento${planned}: ${plural(pending.count, "colaborador", "colaboradores")}.` : null,
    "El detalle va en el reporte."
  ];
  const text = lines.filter((line) => typeof line === "string").join("\n");
  return text.length <= MESSAGE_MAX ? text : `${text.slice(0, MESSAGE_MAX - 1).trimEnd()}…`;
}
