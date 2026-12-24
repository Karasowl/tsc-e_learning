/**
 * Hojas de Excel que se escriben por partes: los renglones salen conforme se leen, así que
 * un reporte de veinte mil no se junta en la memoria.
 */
import { PassThrough } from "node:stream";
import ExcelJS from "exceljs";
import type { FastifyReply, FastifyRequest } from "fastify";
import { attachment } from "./downloads.js";
import { localParts } from "./time.js";

type Kind = "text" | "number" | "percent" | "date";
type Value = string | number | Date | null;

export type ExcelColumn<Row> = {
  label: string;
  /** Ancho en letras. */
  width: number;
  /** De costumbre, texto. Un porcentaje se da de 0 a 100. */
  kind?: Kind;
  value: (row: Row) => Value;
};
export type ExcelFact = { label: string; value: Value; kind?: Kind };

const FORMAT: Record<Kind, string> = {
  // Como texto, lo que empiece con = + - o @ se queda como texto aunque alguien edite la celda.
  text: "@",
  number: "General",
  percent: "0.0%",
  date: "dd/mm/yyyy"
};

const FONT = { name: "Calibri", size: 11 };

/** Al imprimirlo, todas las columnas en el ancho de la hoja y las páginas que hagan falta. */
const PRINT = { fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

const MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const COMPANY = "TSC Private Security Consulting";

function cellValue(value: Value, kind: Kind): Value {
  if (value instanceof Date) {
    // Excel guarda días sin zona horaria: se le da el día de calendario de México.
    const { year, month, day } = localParts(value);
    return new Date(Date.UTC(year, month - 1, day));
  }
  // Un decimal y hacia abajo, como en pantalla: 79.96 no puede leerse como 80.
  return kind === "percent" && typeof value === "number" ? Math.floor(value * 10 + 1e-9) / 1000 : value;
}

export class ExcelFile {
  private readonly workbook: ExcelJS.stream.xlsx.WorkbookWriter;

  constructor(private readonly output: PassThrough) {
    this.workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: true });
    this.workbook.creator = COMPANY;
    this.workbook.lastModifiedBy = COMPANY;
  }

  /** Tabla con encabezado fijo y filtros. `rows` puede ir llegando de la base. */
  async table<Row>(name: string, columns: ExcelColumn<Row>[], rows: Iterable<Row> | AsyncIterable<Row>): Promise<void> {
    const sheet = this.workbook.addWorksheet(name, {
      views: [{ state: "frozen", ySplit: 1 }],
      pageSetup: { ...PRINT, orientation: "landscape", printTitlesRow: "1:1" }
    });
    // Cifras y fechas van al centro, debajo de su encabezado.
    const horizontal = (kind: Kind) => (kind === "text" ? "left" : "center");
    sheet.columns = columns.map(({ label, width, kind = "text" }) => ({
      header: label,
      width,
      style: { font: FONT, numFmt: FORMAT[kind], alignment: { vertical: "top", horizontal: horizontal(kind), wrapText: kind === "text" } }
    }));
    const header = sheet.getRow(1);
    header.height = 22;
    header.eachCell((cell, at) => {
      cell.font = { ...FONT, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFA82431" } };
      cell.alignment = { vertical: "middle", horizontal: horizontal(columns[at - 1]?.kind ?? "text") };
    });
    header.commit();

    let last = 1;
    for await (const row of rows) {
      if (this.output.destroyed) {
        // Cancelaron la descarga: no tiene caso seguir leyendo.
        return;
      }
      sheet.addRow(columns.map(({ kind = "text", value }) => cellValue(value(row), kind))).commit();
      last += 1;
    }
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: last, column: columns.length } };
    sheet.commit();
  }

  /** Datos sueltos: a la izquierda qué es y a la derecha cuánto o cuál. */
  facts(name: string, facts: ExcelFact[]): void {
    const sheet = this.workbook.addWorksheet(name, { pageSetup: PRINT });
    sheet.columns = [{ width: 34 }, { width: 90 }];
    for (const { label, value, kind = "text" } of facts) {
      const row = sheet.addRow([label, cellValue(value, kind)]);
      row.getCell(1).font = { ...FONT, bold: true };
      row.getCell(1).alignment = { vertical: "top" };
      row.getCell(2).numFmt = FORMAT[kind];
      row.getCell(2).alignment = { vertical: "top", horizontal: "left", wrapText: true };
      row.commit();
    }
    sheet.commit();
  }

  finish(): Promise<void> {
    return this.workbook.commit();
  }
}

/**
 * Contesta con un Excel que se va escribiendo mientras se descarga. Si algo falla a la
 * mitad, la descarga se corta: es mejor que un archivo incompleto que parece bueno.
 */
export function sendExcel(
  request: FastifyRequest,
  reply: FastifyReply,
  name: string,
  write: (file: ExcelFile) => Promise<void>
): FastifyReply {
  const output = new PassThrough();
  const file = new ExcelFile(output);
  void write(file)
    .then(() => file.finish())
    .catch((error: Error) => {
      request.log.error({ err: error }, "No se pudo terminar un Excel");
      output.destroy(error);
    });
  return reply.header("content-disposition", attachment(name)).type(MIME_TYPE).send(output);
}
