/**
 * Lee lo que se pega de Excel o viene en un CSV: separa los renglones y reconoce qué trae
 * cada columna, por su título o, si no hay títulos, por lo que tiene adentro.
 */
import type { ImportRow } from "@/lib/contract";
import { normalize } from "@/lib/format";

/** Los apellidos pueden venir en una o dos columnas aparte del nombre. */
export type ColumnKind = keyof ImportRow | "lastName";
export const COLUMN_KINDS: Array<{ value: ColumnKind; label: string }> = [
  { value: "name", label: "Nombre" },
  { value: "lastName", label: "Apellidos" },
  { value: "phone", label: "Celular" },
  { value: "employeeCode", label: "Número de empleado" },
  { value: "email", label: "Correo" },
  { value: "service", label: "Servicio" },
  { value: "position", label: "Puesto" },
  { value: "hiredAt", label: "Fecha de ingreso" }
];
/** Qué dato trae cada columna del archivo. Null si no se usa. */
export type Columns = Array<ColumnKind | null>;
export type Table = {
  /** Los títulos. Null si el primer renglón ya era una persona. */
  head: string[] | null;
  rows: string[][];
};
/** Los nombres que ya existen: cómo se pueden escribir y cómo se llaman de verdad. */
export type Known = { services: ReadonlyMap<string, string>; positions: ReadonlyMap<string, string> };

/** Para comparar nombres escritos de otra forma: sin acentos, mayúsculas ni espacios dobles. */
export const sameName = (text: string) => normalize(text).replace(/\s+/g, " ");

// ---------------------------------------------------------------------------
// De archivo a texto, y de texto a celdas
// ---------------------------------------------------------------------------

/** El texto del archivo, con sus acentos. Lanza con lo que hay que hacer si no es una lista. */
export async function readFile(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Excel también guarda el texto así, con dos letras por cada una.
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (bytes.includes(0)) {
    throw new Error(
      /\.(xls\w?|ods)$/i.test(file.name)
        ? "Ese archivo es de Excel. Ábrelo, copia los renglones y pégalos aquí."
        : "Ese archivo no es una lista de personas. Sube un CSV, o copia los renglones y pégalos aquí."
    );
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Excel en Windows guarda el CSV con otra tabla de letras: así no se pierden las eñes.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Excel copia con tabuladores. Un CSV trae comas o, según cómo esté la computadora, el otro signo. */
function delimiterOf(text: string): string {
  if (text.includes("\t")) {
    return "\t";
  }
  const [line = ""] = text.split("\n").filter((item) => item.trim());
  return line.split(";").length > line.split(",").length ? ";" : ",";
}

function readCells(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const delimiter = delimiterOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(tidy(cell));
    cell = "";
  };
  for (let at = 0; at < text.length; at += 1) {
    const char = text.charAt(at);
    if (quoted) {
      if (char !== '"') {
        cell += char;
      } else if (text.charAt(at + 1) === '"') {
        cell += '"';
        at += 1;
      } else {
        quoted = false;
      }
    } else if (char === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (char === delimiter) {
      endCell();
    } else if (char === "\n") {
      endCell();
      rows.push(row);
      row = [];
    } else {
      cell += char;
    }
  }
  endCell();
  rows.push(row);
  return rows.filter((cells) => cells.some(Boolean));
}

/** Lo que se escribe para decir que no hay dato. */
const NOTHING = /^(n\/?a|s\/?[nc]|[-.x]+|no tiene|no aplica|ninguno|pendiente|sin \S+)$/i;

function tidy(cell: string): string {
  const text = cell
    .replace(/[\s\u00A0]+/g, " ")
    .trim()
    // Trucos de Excel para no perder los ceros: ="0012" y '0012.
    .replace(/^="?([^"]*)"?$/, "$1")
    .replace(/^'/, "");
  return NOTHING.test(text) ? "" : text;
}

// ---------------------------------------------------------------------------
// Qué trae cada columna
// ---------------------------------------------------------------------------

/** Se parecen a una de las nuestras y no lo son: el teléfono de emergencia no es el de la persona. */
const NOT_OURS = /emergencia|familiar|beneficiari|recados|\bcasa\b|nacimiento|cliente|jefe|supervisor|postal|bancaria/;
const TITLES: Array<[RegExp, ColumnKind]> = [
  [/^apellidos?\b|^(primer|segundo|1er|2o|2do) apellido|^(apellido |ap )?(paterno|materno|pat|mat)$/, "lastName"],
  [/correo|e ?mail|^mail/, "email"],
  [/celular|telefono|whats ?app|movil|\b(cel|tel)\b/, "phone"],
  [/ingreso|contratacion|antiguedad|^(fecha (de )?)?(alta|inicio)$/, "hiredAt"],
  [/servicio|centro de trabajo|^(lugar|sitio|sede|ubicacion|adscripcion|asignacion|instalacion|planta)\b/, "service"],
  [/puesto|cargo|^(posicion|funcion|categoria)\b/, "position"],
  [/^(no|num|numero|n|id)$|\b(no|num|numero|id) (de )?(emp|nomina|colaborador|elemento|trabajador|credencial)|^(clave|codigo|nomina|credencial|matricula)\b/, "employeeCode"],
  [/^nombres?\b|^(colaborador|empleado|elemento|trabajador|persona)$/, "name"]
];

function kindOf(title: string): ColumnKind | null {
  const text = normalize(title)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return text && !NOT_OURS.test(text) ? (TITLES.find(([pattern]) => pattern.test(text))?.[1] ?? null) : null;
}

const digits = (cell: string) => cell.replace(/\D/g, "");
const isPhone = (cell: string) => /^[\d\s()+./-]+$/.test(cell) && digits(cell).length >= 10 && digits(cell).length <= 13;
const isCode = (cell: string) => /\d/.test(cell) && /^[\w.\-/]{1,20}$/.test(cell);
const isData = (cell: string) => cell.includes("@") || digits(cell).length >= 4;

export function readTable(source: string): Table {
  const rows = readCells(source);
  // Los títulos no siempre van en el primer renglón: arriba suele venir el nombre de la lista.
  const scores = rows.slice(0, 10).map((row) => (row.some(isData) ? 0 : new Set(row.map(kindOf).filter(Boolean)).size));
  const best = Math.max(0, ...scores);
  const at = best > 0 ? scores.indexOf(best) : -1;
  return { head: at >= 0 ? (rows[at] ?? null) : null, rows: rows.slice(at + 1) };
}

export const widthOf = ({ head, rows }: Table) => Math.max(head?.length ?? 0, ...rows.map((row) => row.length));
export const valuesOf = ({ rows }: Table, column: number) => rows.map((row) => row[column] ?? "").filter(Boolean);

/** Qué trae cada columna. Un dato sale de una sola, salvo los apellidos. */
export function understand(table: Table, known: Known): Columns {
  const width = widthOf(table);
  const columns: Columns = Array.from({ length: width }, (_, index) => (table.head ? kindOf(table.head[index] ?? "") : null));
  if (!table.head) {
    guess(table, known, columns);
  }
  const used = new Set<ColumnKind>();
  return columns.map((kind, index) => {
    const own = kind === "name" && mostly(valuesOf(table, index), isCode) ? "employeeCode" : kind;
    if (!own || (own !== "lastName" && used.has(own)) || (own === "employeeCode" && isCount(valuesOf(table, index)))) {
      return null;
    }
    used.add(own);
    return own;
  });
}

const mostly = (values: string[], test: (value: string) => boolean) => values.length > 0 && values.filter(test).length > values.length / 2;

/** 1, 2, 3, 4: es la cuenta de los renglones, no el número de empleado. */
const isCount = (values: string[]) => values.every((value, index) => Number(value) === index + 1);

/** Sin títulos: por cómo se ve lo que trae cada columna. */
function guess(table: Table, { services, positions }: Known, columns: Columns) {
  const tests: Array<[ColumnKind, (value: string) => boolean]> = [
    ["email", (value) => value.includes("@")],
    ["phone", isPhone],
    ["hiredAt", (value) => readDay(value, false) !== null],
    ["service", (value) => services.has(sameName(value))],
    ["position", (value) => positions.has(sameName(value))],
    ["name", (value) => /^\D+$/.test(value) && value.includes(" ")],
    ["employeeCode", isCode]
  ];
  for (const [kind, test] of tests) {
    const at = columns.findIndex((current, index) => current === null && mostly(valuesOf(table, index), test));
    if (at >= 0) {
      columns[at] = kind;
    }
  }
}

// ---------------------------------------------------------------------------
// De celdas a una persona
// ---------------------------------------------------------------------------

const SMALL_WORDS = new Set(["de", "del", "la", "las", "los", "y"]);

/** "LUIS PÉREZ DE LA CRUZ" sale en sus constancias como "Luis Pérez de la Cruz". */
function properName(name: string): string {
  if (/\p{Lu}/u.test(name) && /\p{Ll}/u.test(name)) {
    return name;
  }
  return name.toLowerCase().replace(/\p{L}+/gu, (word, at: number) => (at > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)));
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const OTHER_MONTHS: Record<string, string> = { jan: "ene", apr: "abr", aug: "ago", set: "sep", dec: "dic" };
const NUMBERS_DAY = /^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4}|\d{2})\b/;

/** "2026-01-31", "31-ene-26" o "31 de enero de 2026" como 31/01/2026. Null si no es una fecha. */
function readDay(text: string, monthFirst: boolean): string | null {
  const value = normalize(text);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(value);
  const words = /^(\d{1,2})[/. -]+(?:de )?([a-z]{3})[a-z]*[/. -]+(?:del? )?(\d{4}|\d{2})\b/.exec(value);
  const numbers = NUMBERS_DAY.exec(value);
  if (iso) {
    return toDay(iso[1], iso[2], iso[3]);
  }
  if (words) {
    const month = MONTHS.indexOf(OTHER_MONTHS[words[2] ?? ""] ?? words[2] ?? "") + 1;
    return month > 0 ? toDay(words[3], month, words[1]) : null;
  }
  return numbers ? (monthFirst ? toDay(numbers[3], numbers[1], numbers[2]) : toDay(numbers[3], numbers[2], numbers[1])) : null;
}

function toDay(year: string | undefined, month: string | number | undefined, day: string | undefined): string {
  const [y, m, d] = [Number(year), Number(month), Number(day)];
  const full = y >= 100 ? y : y <= 40 ? 2000 + y : 1900 + y;
  return [String(d).padStart(2, "0"), String(m).padStart(2, "0"), full].join("/");
}

/** Un Excel en inglés pone primero el mes. Se nota en la columna completa, no en un renglón. */
function putsMonthFirst(values: string[]): boolean {
  const dates = values.flatMap((value) => {
    const match = NUMBERS_DAY.exec(value);
    return match ? [[Number(match[1]), Number(match[2])] as const] : [];
  });
  return dates.some(([, second]) => second > 12) && dates.every(([first]) => first <= 12);
}

/** Cada renglón como lo pide la API, solo con lo que trae. */
export function toRows(table: Table, columns: Columns): ImportRow[] {
  const dateAt = columns.indexOf("hiredAt");
  const monthFirst = dateAt >= 0 && putsMonthFirst(valuesOf(table, dateAt));
  return table.rows.map((cells) => {
    const read = (kind: ColumnKind) => columns.flatMap((own, index) => (own === kind ? (cells[index] ?? "") : [])).join(" ").trim();
    const { hiredAt, ...rest } = {
      employeeCode: read("employeeCode"),
      phone: read("phone"),
      email: read("email"),
      service: read("service"),
      position: read("position"),
      hiredAt: read("hiredAt")
    };
    return withoutEmpty({
      name: properName(`${read("name")} ${read("lastName")}`.trim()),
      ...rest,
      // Una fecha que no se entiende se manda como venía, para que salga por corregir.
      hiredAt: hiredAt && (readDay(hiredAt, monthFirst) ?? hiredAt)
    });
  });
}

/** Una celda vacía no se manda: así no borra lo que la persona ya tiene. */
export function withoutEmpty({ name, ...rest }: Required<ImportRow>): ImportRow {
  return { name, ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value)) };
}
