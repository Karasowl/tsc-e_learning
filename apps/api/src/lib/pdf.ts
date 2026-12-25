/**
 * PDF con la letra, el logotipo y los colores de TSC. La constancia usa lo de arriba
 * (letras, medir y acomodar texto, imágenes) y los documentos de varias páginas, como el
 * reporte para clientes o la lista de asistencia, usan `Sheet`.
 */
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { getPrisma } from "@tsc-capacita/db";
import type { TrafficLight } from "../contract.js";
import { soundPng } from "./image-bytes.js";
import { readFromStorage } from "./storage.js";

const ASSETS = resolve(dirname(fileURLToPath(import.meta.url)), "../../assets");

const cache = new Map<string, Promise<Buffer>>();
/** Archivo que viene con la API (letra, logotipo, fondo). Se lee una sola vez. */
export function bundled(name: string): Promise<Buffer> {
  let pending = cache.get(name);
  if (!pending) {
    pending = readFile(resolve(ASSETS, name));
    cache.set(name, pending);
  }
  return pending;
}

// ---------------------------------------------------------------------------
// Letras
// ---------------------------------------------------------------------------
const FONT_FILES = {
  regular: "HankenGrotesk-Regular.ttf",
  semibold: "HankenGrotesk-SemiBold.ttf",
  bold: "HankenGrotesk-Bold.ttf",
  /** Títulos. */
  display: "SairaCondensed-Bold.ttf",
  /** Folios y códigos. */
  mono: "IBMPlexMono-Medium.ttf",
  /** El nombre en la constancia. */
  script: "GreatVibes-Regular.ttf"
} as const;
export type FontName = keyof typeof FONT_FILES;

/** En la letra de los folios el espacio es lo último del archivo, y al medirlo se leía de más. Estos ceros lo evitan. */
const PADDING = Buffer.alloc(16);

export async function embedFonts<Name extends FontName>(doc: PDFDocument, names: Name[]): Promise<Record<Name, PDFFont>> {
  doc.registerFontkit(fontkit);
  const fonts = await Promise.all(
    names.map(async (name) => {
      const bytes = Buffer.concat([await bundled(`fonts/${FONT_FILES[name]}`), PADDING]);
      return doc.embedFont(bytes, { subset: true, features: { liga: false } });
    })
  );
  return Object.fromEntries(names.map((name, index) => [name, fonts[index]!])) as Record<Name, PDFFont>;
}

const characters = new WeakMap<PDFFont, Set<number>>();

/** Texto que esa letra sí puede escribir: acentos unidos, en un renglón y sin emoji. */
export function cleanText(font: PDFFont, text: string): string {
  let known = characters.get(font);
  if (!known) {
    known = new Set(font.getCharacterSet());
    characters.set(font, known);
  }
  return [...text.normalize("NFC").replace(/\s+/g, " ")]
    .filter((character) => known.has(character.codePointAt(0)!))
    .join("")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** Tamaño con el que un renglón cabe en ese ancho, sin bajar de `min`. */
export function fitSize(font: PDFFont, text: string, size: number, maxWidth: number, min = 7): number {
  const width = font.widthOfTextAtSize(text, size);
  return width <= maxWidth ? size : Math.max(min, (size * maxWidth) / width);
}

/** Recorta con puntos suspensivos lo que no cabe. */
export function truncate(font: PDFFont, text: string, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) {
    return text;
  }
  let end = text.length;
  while (end > 0 && font.widthOfTextAtSize(`${text.slice(0, end).trimEnd()}…`, size) > maxWidth) {
    end -= 1;
  }
  return `${text.slice(0, end).trimEnd()}…`;
}

/** Parte un texto en renglones. Una palabra más ancha que el renglón también se parte. */
export function wrapText(font: PDFFont, text: string, size: number, maxWidth: number, maxLines = Infinity): string[] {
  const lines: string[] = [];
  let line = "";
  const fits = (value: string) => font.widthOfTextAtSize(value, size) <= maxWidth;
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) {
      lines.push(line);
    }
    line = word;
    while (!fits(line)) {
      let end = line.length - 1;
      while (end > 1 && !fits(line.slice(0, end))) {
        end -= 1;
      }
      lines.push(line.slice(0, end));
      line = line.slice(end);
    }
  }
  if (line) {
    lines.push(line);
  }
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = truncate(font, `${kept[maxLines - 1]} ${lines[maxLines]}…`, size, maxWidth);
    return kept;
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Imágenes
// ---------------------------------------------------------------------------

/** PNG o JPG. Null si es de otro tipo, está dañada o es desmedida: el documento sale sin ella. */
export async function embedImage(doc: PDFDocument, bytes: Uint8Array): Promise<PDFImage | null> {
  try {
    if (bytes[0] !== 0x89 || bytes[1] !== 0x50) {
      return await doc.embedJpg(bytes);
    }
    const png = await soundPng(bytes);
    return png && (await doc.embedPng(png));
  } catch {
    return null;
  }
}

/** Una imagen subida a la plataforma (firma, fondo). Null si ya no está o no se puede usar. */
export async function embedAsset(doc: PDFDocument, assetId: string | null): Promise<PDFImage | null> {
  const asset = assetId
    ? await getPrisma().asset.findUnique({ where: { id: assetId }, select: { storageKey: true } })
    : null;
  const bytes = asset ? await readFromStorage(asset.storageKey).catch(() => null) : null;
  return bytes ? embedImage(doc, bytes) : null;
}

// ---------------------------------------------------------------------------
// Colores para papel
// ---------------------------------------------------------------------------
const hex = (value: string): RGB =>
  rgb(parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255);

export const INK = {
  red: hex("#a82431"),
  maroon: hex("#551e1b"),
  text: hex("#121e23"),
  muted: hex("#56646c"),
  line: hex("#d5dadd"),
  soft: hex("#f5f3ef"),
  white: hex("#ffffff"),
  green: hex("#1f7a4d"),
  yellow: hex("#96650c")
} as const;

export const toneColor = (tone: TrafficLight | undefined): RGB =>
  tone === "GREEN" ? INK.green : tone === "YELLOW" ? INK.yellow : tone === "RED" ? INK.red : INK.muted;

// ---------------------------------------------------------------------------
// Documentos de varias páginas
// ---------------------------------------------------------------------------
const TSC = "TSC Private Security Consulting";
const MARGIN = 46;
const BOTTOM = 58;
const LEADING = 1.35;

export type Cell = string | { text: string; tone?: TrafficLight; bold?: boolean; mono?: boolean; /** Segundo renglón, más chico. */ detail?: string };
export type Column = { label: string; /** Parte del ancho que le toca. */ width: number; align?: "left" | "right" | "center" };

/** Hoja carta. Lo que no cabe pasa solo a la página siguiente. */
export class Sheet {
  private page!: PDFPage;
  private y = 0;

  private constructor(
    private readonly doc: PDFDocument,
    private readonly fonts: Record<"regular" | "semibold" | "bold" | "display" | "mono", PDFFont>,
    private readonly input: { title: string; footer: string },
    private readonly size: [number, number]
  ) {}

  /** `eyebrow` va chiquito arriba del título y `lines` debajo: de quién es, qué periodo abarca. */
  static async create(input: {
    title: string;
    eyebrow?: string;
    lines?: string[];
    /** Abajo a la izquierda de cada página. */
    footer: string;
    landscape?: boolean;
  }): Promise<Sheet> {
    const doc = await PDFDocument.create();
    const fonts = await embedFonts(doc, ["regular", "semibold", "bold", "display", "mono"]);
    doc.setTitle(input.title);
    doc.setAuthor(TSC);
    doc.setCreator(TSC);
    doc.setProducer(TSC);
    doc.setLanguage("es-MX");
    const sheet = new Sheet(doc, fonts, input, input.landscape ? [792, 612] : [612, 792]);
    await sheet.cover(input);
    return sheet;
  }

  get width(): number {
    return this.size[0] - MARGIN * 2;
  }

  private async cover(input: { title: string; eyebrow?: string; lines?: string[] }) {
    this.page = this.doc.addPage(this.size);
    const [pageWidth, pageHeight] = this.size;
    this.page.drawRectangle({ x: 0, y: pageHeight - 6, width: pageWidth, height: 6, color: INK.red });
    this.y = pageHeight - 40;

    const logo = await embedImage(this.doc, await bundled("tsc-logo.png"));
    const logoHeight = 62;
    const logoWidth = logo ? (logo.width * logoHeight) / logo.height : 0;
    if (logo) {
      this.page.drawImage(logo, { x: pageWidth - MARGIN - logoWidth, y: this.y - logoHeight + 6, width: logoWidth, height: logoHeight });
    }
    const width = this.width - logoWidth - 20;
    const top = this.y;
    if (input.eyebrow) {
      this.text(input.eyebrow.toUpperCase(), { font: "semibold", size: 8.5, color: INK.red, width, spacing: 4 });
    }
    this.text(input.title, { font: "display", size: 25, color: INK.text, width, leading: 1.08, spacing: 5 });
    for (const line of input.lines ?? []) {
      this.text(line, { size: 10, color: INK.muted, width });
    }
    this.y = Math.min(this.y, top - logoHeight) - 12;
    this.rule();
    this.y -= 16;
  }

  private rule() {
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: MARGIN + this.width, y: this.y },
      thickness: 0.75,
      color: INK.line
    });
  }

  private nextPage() {
    this.page = this.doc.addPage(this.size);
    this.y = this.size[1] - 34;
    const { semibold } = this.fonts;
    this.page.drawText(truncate(semibold, cleanText(semibold, this.input.title), 8.5, this.width), {
      x: MARGIN,
      y: this.y,
      size: 8.5,
      font: semibold,
      color: INK.muted
    });
    this.y -= 9;
    this.rule();
    this.y -= 20;
  }

  /** Pasa de página si no cabe un bloque de esa altura. */
  keep(height: number): this {
    if (this.y - height < BOTTOM) {
      this.nextPage();
    }
    return this;
  }

  space(points: number): this {
    this.y -= points;
    return this;
  }

  private text(
    value: string,
    options: { font?: "regular" | "semibold" | "bold" | "display" | "mono"; size?: number; color?: RGB; width?: number; leading?: number; spacing?: number } = {}
  ) {
    const font = this.fonts[options.font ?? "regular"];
    const size = options.size ?? 10;
    const height = size * (options.leading ?? LEADING);
    for (const line of wrapText(font, cleanText(font, value), size, options.width ?? this.width)) {
      this.keep(height);
      this.page.drawText(line, { x: MARGIN, y: this.y - size, size, font, color: options.color ?? INK.text });
      this.y -= height;
    }
    this.y -= options.spacing ?? 0;
  }

  /** Título de un apartado. Se lleva consigo al menos el primer renglón de lo que sigue. */
  section(title: string, note?: string): this {
    this.keep(note ? 96 : 78);
    this.y -= 8;
    this.page.drawRectangle({ x: MARGIN, y: this.y - 14, width: 3, height: 15, color: INK.red });
    const { display } = this.fonts;
    this.page.drawText(truncate(display, cleanText(display, title), 15, this.width - 12), {
      x: MARGIN + 11,
      y: this.y - 12.5,
      size: 15,
      font: display,
      color: INK.text
    });
    this.y -= 24;
    if (note) {
      this.text(note, { size: 9, color: INK.muted, spacing: 5 });
    }
    return this;
  }

  paragraph(value: string, options: { muted?: boolean; bold?: boolean; size?: number } = {}): this {
    for (const part of value.split(/\n+/).filter((line) => line.trim())) {
      this.text(part, {
        font: options.bold ? "semibold" : "regular",
        size: options.size ?? 10.5,
        color: options.muted ? INK.muted : INK.text,
        spacing: 6
      });
    }
    return this;
  }

  /** Cifras grandes, una junto a otra. */
  stats(items: Array<{ label: string; value: string; tone?: TrafficLight }>): this {
    const perRow = Math.min(items.length, 4);
    const gap = 10;
    const width = (this.width - gap * (perRow - 1)) / perRow;
    const { display, regular } = this.fonts;
    for (let start = 0; start < items.length; start += perRow) {
      const row = items.slice(start, start + perRow).map((item) => ({
        ...item,
        lines: wrapText(regular, cleanText(regular, item.label), 8.5, width - 22, 3)
      }));
      const height = 44 + Math.max(...row.map((item) => item.lines.length)) * 11;
      this.keep(height + 10);
      row.forEach((item, index) => {
        const x = MARGIN + index * (width + gap);
        this.page.drawRectangle({ x, y: this.y - height, width, height, color: INK.soft });
        this.page.drawRectangle({ x, y: this.y - height, width: 3, height, color: toneColor(item.tone) });
        const value = cleanText(display, item.value);
        this.page.drawText(value, {
          x: x + 13,
          y: this.y - 30,
          size: fitSize(display, value, 25, width - 22, 11),
          font: display,
          color: item.tone && item.tone !== "NONE" ? toneColor(item.tone) : INK.text
        });
        item.lines.forEach((line, at) =>
          this.page.drawText(line, { x: x + 13, y: this.y - 45 - at * 11, size: 8.5, font: regular, color: INK.muted })
        );
      });
      this.y -= height + 10;
    }
    return this;
  }

  /** Barras horizontales con su porcentaje. `percent` null deja la barra vacía. */
  bars(items: Array<{ label: string; percent: number | null; tone?: TrafficLight; detail?: string }>): this {
    const { regular, semibold } = this.fonts;
    const labelWidth = this.width * 0.42;
    const barWidth = this.width * 0.36;
    const detailX = MARGIN + labelWidth + barWidth + 12;
    for (const item of items) {
      // Seis renglones: el nombre de curso más largo que se acepta, junto con su calificación.
      const lines = wrapText(regular, cleanText(regular, item.label), 9.5, labelWidth - 12, 6);
      const height = Math.max(20, lines.length * 12.5 + 7);
      this.keep(height);
      lines.forEach((line, at) =>
        this.page.drawText(line, { x: MARGIN, y: this.y - 11 - at * 12.5, size: 9.5, font: regular, color: INK.text })
      );
      const y = this.y - 12;
      this.page.drawRectangle({ x: MARGIN + labelWidth, y, width: barWidth, height: 7, color: INK.line });
      const filled = Math.max(0, Math.min(100, item.percent ?? 0));
      if (filled > 0) {
        this.page.drawRectangle({ x: MARGIN + labelWidth, y, width: (barWidth * filled) / 100, height: 7, color: toneColor(item.tone) });
      }
      const value = item.percent === null ? "" : `${Math.floor(item.percent)}%`;
      this.page.drawText(value, { x: detailX, y: this.y - 12, size: 9.5, font: semibold, color: INK.text });
      if (item.detail) {
        this.page.drawText(truncate(regular, cleanText(regular, item.detail), 8.5, MARGIN + this.width - detailX - 38), {
          x: detailX + 38,
          y: this.y - 12,
          size: 8.5,
          font: regular,
          color: INK.muted
        });
      }
      this.y -= height;
    }
    this.y -= 6;
    return this;
  }

  /** Tabla que se parte entre páginas repitiendo su encabezado. Un renglón nunca queda a la mitad. */
  table(columns: Column[], rows: Cell[][], options: { size?: number; /** Alto mínimo del renglón, para dejar espacio de firma. */ rowHeight?: number; grid?: boolean } = {}): this {
    const size = options.size ?? 9;
    const lineHeight = size * 1.32;
    const total = columns.reduce((sum, column) => sum + column.width, 0);
    const widths = columns.map((column) => (column.width / total) * this.width);
    const starts = widths.map((_, index) => MARGIN + widths.slice(0, index).reduce((sum, width) => sum + width, 0));
    const { semibold, regular, bold, mono } = this.fonts;
    const place = (index: number, font: PDFFont, line: string, fontSize: number) => {
      const spare = widths[index]! - 12 - font.widthOfTextAtSize(line, fontSize);
      const align = columns[index]!.align ?? "left";
      return starts[index]! + 6 + (align === "right" ? spare : align === "center" ? spare / 2 : 0);
    };

    const header = () => {
      this.page.drawRectangle({ x: MARGIN, y: this.y - 19, width: this.width, height: 19, color: INK.text });
      columns.forEach((column, index) => {
        const label = truncate(semibold, cleanText(semibold, column.label), 8, widths[index]! - 12);
        this.page.drawText(label, { x: place(index, semibold, label, 8), y: this.y - 12.5, size: 8, font: semibold, color: INK.white });
      });
      this.y -= 19;
    };

    this.keep(19 + lineHeight * 2 + 12);
    header();
    rows.forEach((row, rowIndex) => {
      const cells = columns.map((_, index) => {
        const raw = row[index] ?? "";
        const cell = typeof raw === "string" ? { text: raw } : raw;
        const font = cell.mono ? mono : cell.bold ? bold : cell.tone && cell.tone !== "NONE" ? semibold : regular;
        const cellSize = cell.mono ? size - 1 : size;
        return {
          font,
          size: cellSize,
          color: cell.tone && cell.tone !== "NONE" ? toneColor(cell.tone) : INK.text,
          lines: wrapText(font, cleanText(font, cell.text), cellSize, widths[index]! - 12),
          detail: cell.detail ? wrapText(regular, cleanText(regular, cell.detail), size - 1.5, widths[index]! - 12) : []
        };
      });
      const height = Math.max(
        options.rowHeight ?? 0,
        ...cells.map((cell) => cell.lines.length * lineHeight + cell.detail.length * (lineHeight - 1.5) + 9)
      );
      if (this.y - height < BOTTOM) {
        this.nextPage();
        header();
      }
      if (rowIndex % 2 === 1 && !options.grid) {
        this.page.drawRectangle({ x: MARGIN, y: this.y - height, width: this.width, height, color: INK.soft });
      }
      cells.forEach((cell, index) => {
        let y = this.y - 5 - cell.size;
        for (const line of cell.lines) {
          this.page.drawText(line, { x: place(index, cell.font, line, cell.size), y, size: cell.size, font: cell.font, color: cell.color });
          y -= lineHeight;
        }
        for (const line of cell.detail) {
          this.page.drawText(line, { x: place(index, regular, line, size - 1.5), y: y + 1, size: size - 1.5, font: regular, color: INK.muted });
          y -= lineHeight - 1.5;
        }
      });
      this.y -= height;
      this.rule();
      if (options.grid) {
        [...starts, MARGIN + this.width].forEach((x) =>
          this.page.drawLine({ start: { x, y: this.y }, end: { x, y: this.y + height }, thickness: 0.75, color: INK.line })
        );
      }
    });
    this.y -= 14;
    return this;
  }

  /** Renglones para firmar a mano, con el nombre y el cargo debajo. */
  signatures(items: Array<{ name: string; jobTitle: string }>): this {
    this.keep(92);
    this.y -= 52;
    const width = Math.min(200, (this.width - 24 * (items.length - 1)) / items.length);
    const used = width * items.length + 24 * (items.length - 1);
    const { semibold, regular } = this.fonts;
    items.forEach((item, index) => {
      const x = MARGIN + (this.width - used) / 2 + index * (width + 24);
      this.page.drawLine({ start: { x, y: this.y }, end: { x: x + width, y: this.y }, thickness: 0.75, color: INK.text });
      const center = (font: PDFFont, value: string, size: number, y: number, color: RGB) => {
        const line = truncate(font, cleanText(font, value), size, width);
        this.page.drawText(line, { x: x + (width - font.widthOfTextAtSize(line, size)) / 2, y, size, font, color });
      };
      center(semibold, item.name, 9.5, this.y - 13, INK.text);
      center(regular, item.jobTitle, 8.5, this.y - 25, INK.muted);
    });
    this.y -= 40;
    return this;
  }

  async save(): Promise<Buffer> {
    const pages = this.doc.getPages();
    const { regular } = this.fonts;
    pages.forEach((page, index) => {
      const count = `Página ${index + 1} de ${pages.length}`;
      const countWidth = regular.widthOfTextAtSize(count, 8);
      const footer = truncate(regular, cleanText(regular, this.input.footer), 8, this.width - countWidth - 20);
      page.drawText(footer, { x: MARGIN, y: 30, size: 8, font: regular, color: INK.muted });
      page.drawText(count, { x: MARGIN + this.width - countWidth, y: 30, size: 8, font: regular, color: INK.muted });
    });
    return Buffer.from(await this.doc.save());
  }
}
