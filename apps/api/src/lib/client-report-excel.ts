/** El reporte para un cliente en Excel, con una hoja por apartado encendido. Sale de lo que se congeló al guardarlo. */
import type { ClientReportData } from "../contract.js";
import { checkUrl } from "./client-report-pdf.js";
import { onTimeText, periodText } from "./client-report-text.js";
import type { ExcelColumn, ExcelFile } from "./excel.js";
import { listText } from "./text.js";

const date = (value: string | null) => (value ? new Date(value) : null);

/** Sin las columnas que no llevan nada: una columna vacía de calificaciones delata que se quitaron. */
const withValues = <Row>(columns: ExcelColumn<Row>[], rows: Row[]) =>
  columns.filter((column) => rows.length === 0 || rows.some((row) => column.value(row) !== null));

const table = <Row>(file: ExcelFile, name: string, rows: Row[], columns: ExcelColumn<Row>[]) =>
  file.table(name, withValues(columns, rows), rows);

export async function writeClientReport(file: ExcelFile, data: ClientReportData): Promise<void> {
  const { summary, courses, people, topics, sessions, pending } = data;
  const certificates = (people ?? []).flatMap((person) => person.certificates.map((item) => ({ ...item, name: person.name })));
  file.facts("Reporte", [
    { label: "Reporte de capacitación", value: data.title },
    ...(data.clientName ? [{ label: "Cliente", value: data.clientName }] : []),
    { label: data.serviceNames.length === 1 ? "Servicio" : "Servicios", value: listText(data.serviceNames) },
    { label: "Periodo", value: periodText(new Date(data.from), new Date(data.to)) },
    { label: "Preparado", value: date(data.generatedAt), kind: "date" },
    ...(data.intro ? [{ label: "Mensaje", value: data.intro }] : []),
    ...(data.plan ? [{ label: "Plan de trabajo", value: data.plan }] : []),
    ...(onTimeText(pending) ? [{ label: "En curso", value: onTimeText(pending) }] : []),
    { label: "Alcance", value: data.scopeNote },
    ...(certificates.length > 0 ? [{ label: "Para comprobar un folio", value: checkUrl() }] : []),
    { label: "Preparó", value: "TSC Private Security Consulting" }
  ]);
  if (summary) {
    file.facts("Resumen", [
      { label: "Resultado", value: summary.verdict },
      { label: "Cumplimiento", value: summary.compliance.percent, kind: "percent" },
      { label: "Acreditaciones requeridas", value: summary.compliance.assigned, kind: "number" },
      { label: "Acreditadas y vigentes", value: summary.compliance.accredited, kind: "number" },
      { label: "Colaboradores", value: summary.people, kind: "number" },
      { label: "Constancias emitidas en el periodo", value: summary.certificates, kind: "number" },
      { label: "Horas de capacitación", value: summary.hours, kind: "number" }
    ]);
  }
  if (courses) {
    await table(file, "Cursos", courses, [
      { label: "Curso", width: 46, value: (item) => item.title },
      { label: "Tipo", width: 24, value: (item) => (item.kind === "SITE_ORDERS" ? "Consignas del servicio" : "Curso") },
      { label: "Lo necesitan", width: 16, kind: "number", value: (item) => item.compliance.assigned },
      { label: "Acreditados y vigentes", width: 25, kind: "number", value: (item) => item.compliance.accredited },
      { label: "Cumplimiento", width: 16, kind: "percent", value: (item) => item.compliance.percent },
      { label: "Calificación promedio", width: 24, kind: "percent", value: (item) => item.averageScore }
    ]);
  }
  if (people) {
    await table(file, "Colaboradores", people, [
      { label: "Colaborador", width: 34, value: (person) => person.name },
      { label: "Puesto", width: 26, value: (person) => person.jobTitle },
      { label: "Servicio", width: 32, value: (person) => person.serviceName },
      { label: "Cursos al día", width: 16, kind: "number", value: (person) => person.accredited },
      { label: "Cursos requeridos", width: 20, kind: "number", value: (person) => person.required },
      { label: "Calificación promedio", width: 24, kind: "percent", value: (person) => person.averageScore }
    ]);
  }
  if (certificates.length > 0) {
    await table(file, "Constancias", certificates, [
      { label: "Colaborador", width: 34, value: (item) => item.name },
      { label: "Curso", width: 46, value: (item) => item.courseTitle },
      { label: "Folio", width: 26, value: (item) => item.folio },
      { label: "Emitida", width: 14, kind: "date", value: (item) => date(item.issuedAt) },
      { label: "Vigente hasta", width: 16, kind: "date", value: (item) => date(item.validUntil) },
      { label: "Calificación", width: 15, kind: "percent", value: (item) => item.scorePercent }
    ]);
  }
  if (topics) {
    await table(file, "Temas", topics, [
      { label: "Tema", width: 46, value: (item) => item.topic },
      { label: "Respuestas correctas", width: 22, kind: "number", value: (item) => item.correct },
      { label: "Respuestas", width: 14, kind: "number", value: (item) => item.total },
      { label: "Resultado", width: 13, kind: "percent", value: (item) => item.percent }
    ]);
  }
  if (sessions) {
    await table(file, "Capacitación en sitio", sessions, [
      { label: "Fecha", width: 14, kind: "date", value: (item) => date(item.startsAt) },
      { label: "Sesión", width: 40, value: (item) => item.title },
      { label: "Temas", width: 50, value: (item) => listText(item.topics) || null },
      { label: "Lugar", width: 32, value: (item) => item.place },
      { label: "Impartió", width: 30, value: (item) => item.instructorName },
      { label: "Asistentes", width: 13, kind: "number", value: (item) => item.attended }
    ]);
  }
  if (pending) {
    await table(file, "Seguimiento", pending.items, [
      { label: "Colaborador", width: 34, value: (item) => item.name },
      { label: "Curso", width: 46, value: (item) => item.courseTitle },
      { label: "Situación", width: 34, value: (item) => item.situation },
      { label: "Lo que sigue", width: 44, value: (item) => item.plan },
      { label: "Fecha", width: 14, kind: "date", value: (item) => date(item.date) }
    ]);
  }
}
