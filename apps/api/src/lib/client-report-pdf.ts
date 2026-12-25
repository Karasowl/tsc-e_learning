/** El reporte para un cliente, en hojas para imprimir o mandar. Sale siempre de lo que se congeló al guardarlo. */
import type { ClientReportData, TopicScore } from "../contract.js";
import { onTimeText, periodText } from "./client-report-text.js";
import { getConfig } from "./config.js";
import { Sheet, type Cell, type Column } from "./pdf.js";
import { listText, percentText, plural } from "./text.js";
import { formatLongDate, formatShortDate } from "./time.js";

/** Dónde teclea el cliente un folio para comprobarlo. */
export const checkUrl = () => `${getConfig().webPublicUrl.replace(/\/+$/, "")}/verificar`;

const day = (value: string | null, empty = "") => (value ? formatShortDate(new Date(value)) : empty);
const score = (value: number | null) => (value === null ? "" : percentText(value));

type ReportColumn<Row> = Column & { cell: (row: Row) => Cell };

/** Con estos renglones o menos, una tabla cabe en una hoja y no se parte entre dos. */
const SHORT_TABLE = 8;

/** Apartado con una tabla. Solo lleva las columnas que sí dicen algo. */
function tableSection<Row>(
  sheet: Sheet,
  input: { title: string; note?: string; rows: Row[]; columns: Array<ReportColumn<Row> | false> }
) {
  const { title, note, rows } = input;
  const columns = input.columns.filter((column) => column !== false);
  if (rows.length <= SHORT_TABLE) {
    sheet.keep(80 + rows.length * 40);
  }
  sheet.section(title, note).table(columns, rows.map((row) => columns.map((column) => column.cell(row))));
}

function summary(sheet: Sheet, { people, compliance, certificates, hours, verdict }: NonNullable<ClientReportData["summary"]>) {
  sheet
    .section("Resumen")
    .stats([
      {
        label: `Cumplimiento: ${compliance.accredited} de ${compliance.assigned} acreditaciones requeridas`,
        value: compliance.percent === null ? "Sin medir" : percentText(compliance.percent),
        tone: compliance.light
      },
      { label: people === 1 ? "Colaborador" : "Colaboradores", value: String(people) },
      // Un mes sin constancias nuevas es normal cuando todos están al día.
      ...(certificates > 0 ? [{ label: "Constancias emitidas en el periodo", value: String(certificates) }] : []),
      ...(hours > 0 ? [{ label: "Horas de capacitación que respaldan esas constancias", value: String(hours) }] : [])
    ])
    .space(2)
    .paragraph(verdict, { bold: true, size: 11 });
}

function courses(sheet: Sheet, items: NonNullable<ClientReportData["courses"]>) {
  sheet.section("Avance por curso", "Colaboradores que lo tienen acreditado y vigente, de los que lo necesitan.");
  const groups = [
    { title: "Consignas del servicio", list: items.filter((item) => item.kind === "SITE_ORDERS") },
    { title: "Cursos", list: items.filter((item) => item.kind === "COURSE") }
  ].filter((group) => group.list.length > 0);
  if (groups.length === 0) {
    sheet.paragraph("No hubo cursos que medir en este periodo.", { muted: true });
  }
  for (const { title, list } of groups) {
    if (groups.length > 1) {
      sheet.keep(60).paragraph(title, { bold: true, size: 10 });
    }
    sheet.bars(
      list.map(({ title: label, compliance, averageScore }) => ({
        label: averageScore === null ? label : `${label}. Calificación promedio: ${percentText(averageScore)}`,
        percent: compliance.percent,
        tone: compliance.light,
        detail: `${compliance.accredited} de ${compliance.assigned}`
      }))
    );
  }
}

function people(sheet: Sheet, list: NonNullable<ClientReportData["people"]>, severalServices: boolean) {
  const title = "Colaboradores";
  if (list.length === 0) {
    sheet.section(title).paragraph("Nadie trabajó en el servicio durante este periodo.", { muted: true });
    return;
  }
  tableSection(sheet, {
    title,
    rows: list,
    columns: [
      { label: "Colaborador", width: 40, cell: ({ name, jobTitle }) => ({ text: name, bold: true, ...(jobTitle ? { detail: jobTitle } : {}) }) },
      severalServices && { label: "Servicio", width: 34, cell: (person) => person.serviceName ?? "" },
      list.some((person) => person.required !== null) && {
        label: "Cursos al día",
        width: 22,
        cell: ({ accredited, required, ready }) =>
          required === 0 ? "Sin cursos que medir" : { text: `${accredited} de ${required}`, tone: ready ? "GREEN" : "NONE" }
      },
      list.some((person) => person.averageScore !== null) && {
        label: "Calificación",
        width: 18,
        align: "right",
        cell: (person) => score(person.averageScore)
      }
    ]
  });
}

function certificates(sheet: Sheet, list: NonNullable<ClientReportData["people"]>) {
  const papers = list.flatMap((person) => person.certificates.map((item) => ({ ...item, name: person.name })));
  if (papers.length === 0) {
    return;
  }
  tableSection(sheet, {
    title: "Constancias emitidas en el periodo",
    note: `Cada folio se puede comprobar en ${checkUrl()}`,
    rows: papers,
    columns: [
      { label: "Colaborador", width: 32, cell: (item) => item.name },
      { label: "Curso", width: 36, cell: (item) => item.courseTitle },
      { label: "Folio", width: 33, cell: (item) => ({ text: item.folio, mono: true }) },
      { label: "Emitida", width: 19, cell: (item) => day(item.issuedAt) },
      { label: "Vigente hasta", width: 19, cell: (item) => day(item.validUntil, "No caduca") },
      papers.some((item) => item.scorePercent !== null) && {
        label: "Calificación",
        width: 17,
        align: "right",
        cell: (item) => score(item.scorePercent)
      }
    ]
  });
}

/** Con el mínimo de costumbre para aprobar un examen, un tema ya se domina. */
const MASTERED = 80;

function topics(sheet: Sheet, list: TopicScore[]) {
  sheet.section("Temas", "Respuestas correctas en los exámenes del periodo, por tema.");
  const best = [...list].reverse();
  const groups = [
    { title: "Se dominan", tone: "GREEN" as const, list: best.filter((item) => item.percent >= MASTERED) },
    { title: "Los vamos a reforzar", tone: "YELLOW" as const, list: list.filter((item) => item.percent < MASTERED) }
  ].filter((group) => group.list.length > 0);
  for (const { title, tone, list: items } of groups) {
    sheet
      .keep(60)
      .paragraph(title, { bold: true, size: 10 })
      .bars(items.map(({ topic, percent }) => ({ label: topic, percent, tone })));
  }
}

function sessions(sheet: Sheet, list: NonNullable<ClientReportData["sessions"]>) {
  tableSection(sheet, {
    title: "Capacitación en sitio",
    rows: list,
    columns: [
      { label: "Fecha", width: 20, cell: (item) => day(item.startsAt) },
      {
        label: "Sesión y temas",
        width: 54,
        cell: (item) => ({ text: item.title, bold: true, ...(item.topics.length > 0 ? { detail: listText(item.topics) } : {}) })
      },
      list.some((item) => item.place) && { label: "Lugar", width: 30, cell: (item) => item.place ?? "" },
      list.some((item) => item.instructorName) && { label: "Impartió", width: 30, cell: (item) => item.instructorName ?? "" },
      { label: "Asistentes", width: 16, align: "right", cell: (item) => String(item.attended) }
    ]
  });
}

function pending(sheet: Sheet, block: NonNullable<ClientReportData["pending"]>) {
  const { count, items } = block;
  const title = "Seguimiento";
  const onTime = onTimeText(block);
  if (count === 0) {
    sheet.section(title).paragraph(["No quedan casos de este periodo por reforzar ni fuera de plazo.", onTime].filter(Boolean).join(" "));
    return;
  }
  tableSection(sheet, {
    title,
    note: `${plural(count, "colaborador", "colaboradores")}, cada caso con lo que sigue.`,
    rows: items,
    columns: [
      {
        label: items.some((item) => item.name !== null) ? "Colaborador" : "Casos",
        width: 36,
        cell: ({ name, situation }) => (name === null ? { text: situation, bold: true } : { text: name, bold: true, detail: situation })
      },
      { label: "Curso", width: 40, cell: (item) => item.courseTitle },
      { label: "Lo que sigue", width: 40, cell: (item) => item.plan },
      { label: "Fecha", width: 20, cell: (item) => day(item.date, "Por definir") }
    ]
  });
  if (onTime) {
    sheet.paragraph(`Además, ${onTime}`);
  }
}

export async function clientReportPdf(data: ClientReportData): Promise<Buffer> {
  const period = periodText(new Date(data.from), new Date(data.to));
  const services = listText(data.serviceNames);
  const sheet = await Sheet.create({
    title: data.title,
    eyebrow: "Reporte de capacitación",
    lines: [
      ...(data.clientName ? [data.clientName] : []),
      ...(services && services !== data.clientName ? [`${data.serviceNames.length === 1 ? "Servicio" : "Servicios"}: ${services}`] : []),
      `Periodo: ${period}`,
      `Preparado el ${formatLongDate(new Date(data.generatedAt))}`
    ],
    footer: ["TSC Private Security Consulting", data.clientName].filter(Boolean).join(". ")
  });
  if (data.intro) {
    sheet.paragraph(data.intro).space(4);
  }
  if (data.summary) {
    summary(sheet, data.summary);
  }
  if (data.plan) {
    sheet.section("Plan de trabajo").paragraph(data.plan);
  }
  if (data.courses) {
    courses(sheet, data.courses);
  }
  if (data.people) {
    people(sheet, data.people, data.serviceNames.length > 1);
    certificates(sheet, data.people);
  }
  if (data.topics) {
    topics(sheet, data.topics);
  }
  if (data.sessions) {
    sessions(sheet, data.sessions);
  }
  if (data.pending) {
    pending(sheet, data.pending);
  }
  sheet.section("Alcance").paragraph(data.scopeNote);
  if (data.people?.some((person) => person.certificates.length > 0)) {
    sheet.paragraph(`Para comprobar una constancia, escribe su folio en ${checkUrl()}`);
  }
  return sheet.save();
}
