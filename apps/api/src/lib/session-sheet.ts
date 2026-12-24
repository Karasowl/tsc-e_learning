/** Lista de asistencia de una sesión, para imprimirla y que cada quien firme en su renglón. */
import type { SessionDetail } from "../contract.js";
import { Sheet, type Cell, type Column } from "./pdf.js";
import { TIME_ZONE, formatLongDate } from "./time.js";

/** Para anotar a mano a quien llegue de última hora. */
const SPARE_ROWS = 6;
/** Poco más de un centímetro: lo que ocupa una firma. */
const ROW_HEIGHT = 32;

const clock = new Intl.DateTimeFormat("es-MX", { timeZone: TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true });

/** "1 h 30 min" */
function durationText(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return [...(hours > 0 ? [`${hours} h`] : []), ...(rest > 0 ? [`${rest} min`] : [])].join(" ");
}

export async function sessionSheet(session: SessionDetail): Promise<Buffer> {
  const { course, service, instructor, attendances, durationMin, status } = session;
  const startsAt = new Date(session.startsAt);
  const day = formatLongDate(startsAt);
  const place = session.place ?? (session.meetingUrl ? "En línea" : null);
  const sheet = await Sheet.create({
    title: session.title,
    eyebrow: status === "CANCELLED" ? "Lista de asistencia de una sesión cancelada" : "Lista de asistencia",
    lines: [
      `Fecha: ${day}, ${clock.format(startsAt)}`,
      ...(durationMin ? [`Duración: ${durationText(durationMin)}`] : []),
      ...(place ? [`Lugar: ${place}`] : []),
      ...(service ? [`Servicio: ${service.name}${service.clientName ? `, de ${service.clientName}` : ""}`] : []),
      ...(course ? [`Curso: ${course.title}`] : []),
      ...(instructor ? [`Imparte: ${instructor.name}`] : [])
    ],
    footer: `Lista de asistencia de ${session.title}, ${day}`
  });
  if (session.topics.length > 0) {
    sheet.section("Temas").paragraph(session.topics.join("  ·  "));
  }

  const taken = attendances.some((item) => item.attended !== null);
  const present = attendances.filter((item) => item.attended).length;
  sheet.section("Asistentes", taken ? `Asistieron ${present} de ${attendances.length}.` : undefined);
  const columns: Column[] = [
    { label: "No.", width: 7, align: "right" },
    { label: "Nombre", width: 32 },
    { label: "Núm. de empleado", width: 20 },
    { label: "Puesto", width: 20 },
    ...(taken ? [{ label: "Asistió", width: 10 }] : []),
    { label: "Firma", width: 37 }
  ];
  const rows = attendances.map(({ person, attended }, index): Cell[] => [
    String(index + 1),
    { text: person.name, bold: true },
    person.employeeCode ?? "",
    person.jobTitle ?? "",
    ...(taken ? [attended === null ? "" : attended ? { text: "Sí", tone: "GREEN" as const } : "No"] : [])
  ]);
  const spare = Array.from({ length: status === "SCHEDULED" ? SPARE_ROWS : 0 }, (_, index) => [String(rows.length + index + 1)]);
  sheet.table(columns, [...rows, ...spare], { rowHeight: ROW_HEIGHT, grid: true });
  sheet.signatures([
    { name: instructor?.name ?? "", jobTitle: "Quien impartió la capacitación" },
    { name: "", jobTitle: "Responsable en el servicio" }
  ]);
  return sheet.save();
}
