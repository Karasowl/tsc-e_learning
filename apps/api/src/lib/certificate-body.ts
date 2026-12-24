/**
 * El centro de la constancia: título, nombre, leyenda, curso, temas y datos. Lo que es largo
 * se achica o se parte, y nada se encima.
 */
import { rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { CENTER, HEIGHT, balance, drawLine, type CertificateFonts, type PrintableCertificate, type TextStyle } from "./certificate-sheet.js";
import { fillTemplate } from "./certificate-template.js";
import { INK, cleanText, fitSize } from "./pdf.js";
import { percentText, plural } from "./text.js";
import { formatLongDate } from "./time.js";

const GOLD = rgb(0.76, 0.54, 0.19);

/** Hueco blanco entre el listón de arriba y las firmas. Las de antes traen un renglón más. */
const BODY = { top: 113, bottom: 406, legacyBottom: 392 };
/** Los renglones que quedan junto al código QR no pasan de este ancho. */
const NARROW = 464;
const WIDE = 610;
/** El título queda a la altura de la diagonal del listón. */
const TITLE = 500;

type Block = { height: number; /** Aire que lo separa del anterior. */ gap: number; draw(top: number): void };

/** Texto centrado de uno o varios renglones. */
function textBlock(page: PDFPage, lines: string[], style: TextStyle & { leading: number; gap: number }): Block {
  const step = style.size * style.leading;
  return {
    height: lines.length * step,
    gap: style.gap,
    draw: (top) =>
      lines.forEach((line, index) => drawLine(page, line, CENTER, top + step * (index + 0.5) + style.size * 0.35, style))
  };
}

/** El nombre va en letra manuscrita, salvo que tenga una letra que esa tipografía no trae. */
function nameBlock(page: PDFPage, fonts: CertificateFonts, name: string, scale: number): Block {
  const readable = cleanText(fonts.semibold, name);
  const script = cleanText(fonts.script, readable) === readable;
  const font = script ? fonts.script : fonts.semibold;
  const size = fitSize(font, readable, (script ? 50 : 32) * scale, WIDE, 24);
  // Medio punto de más: al ajustarlo queda justo del ancho y un redondeo lo partiría.
  const lines = balance(font, readable, size, WIDE + 0.5);
  const step = size * (script ? 1.02 : 1.2);
  const height = lines.length * step + 9;
  return {
    height,
    gap: 7,
    draw: (top) => {
      lines.forEach((line, index) =>
        drawLine(page, line, CENTER, top + step * index + size * (script ? 0.8 : 0.9), { font, size, color: INK.maroon })
      );
      page.drawLine({
        start: { x: CENTER - 130, y: HEIGHT - top - height + 1 },
        end: { x: CENTER + 130, y: HEIGHT - top - height + 1 },
        thickness: 1.5,
        color: GOLD
      });
    }
  };
}

/** Los temas seguidos, separados por un punto, en los renglones que ocupen. Los que no caben se cuentan. */
function topicLines(font: PDFFont, topics: string[], shown: number, size: number): string[] {
  const listed = topics.slice(0, shown).map((topic) => cleanText(font, topic));
  const rest = topics.length - listed.length;
  // Con espacios que no se cortan ningún tema queda partido, salvo el que no cabe en un renglón.
  const text = [...listed, ...(rest > 0 ? [`y ${plural(rest, "tema más", "temas más")}`] : [])]
    .map((topic) => (font.widthOfTextAtSize(topic, size) < NARROW - size ? topic.replaceAll(" ", "\u00a0") : topic))
    .join("\u00a0\u00b7 ");
  // El punto separa dentro del renglón. Al final sobra.
  return balance(font, text, size, NARROW).map((line) => line.replace(/\u00a0\u00b7$/, ""));
}

type Fact = { label: string; value: string };

/** Datos cortos en columnas: el nombre del dato y abajo su valor. */
function factsBlock(page: PDFPage, fonts: CertificateFonts, facts: Fact[]): Block {
  const label = { font: fonts.semibold, size: 6.8, color: INK.muted, spacing: 0.7 };
  const value = { font: fonts.semibold, size: 11, color: INK.text };
  const widths = facts.map((fact) =>
    Math.max(
      label.font.widthOfTextAtSize(fact.label.toUpperCase(), label.size) + label.spacing * fact.label.length,
      value.font.widthOfTextAtSize(fact.value, value.size)
    )
  );
  const filled = widths.reduce((sum, width) => sum + width, 0);
  const between = Math.min(44, (NARROW - filled) / Math.max(1, facts.length - 1));
  const total = filled + between * (facts.length - 1);
  return {
    height: 27,
    gap: 13,
    draw: (top) => {
      let x = CENTER - total / 2;
      facts.forEach((fact, index) => {
        const middle = x + widths[index]! / 2;
        drawLine(page, fact.label.toUpperCase(), middle, top + 7, label);
        drawLine(page, fact.value, middle, top + 23, value);
        x += widths[index]! + between;
        if (index < facts.length - 1) {
          page.drawLine({
            start: { x: x - between / 2, y: HEIGHT - top - 1 },
            end: { x: x - between / 2, y: HEIGHT - top - 26 },
            thickness: 0.6,
            color: INK.line
          });
        }
      });
    }
  };
}

/** Con este tamaño los temas quedan en 7 puntos, que en papel todavía se leen bien. */
const READABLE = 0.75;
/** Último recurso, para que nada se encime aunque todo sea larguísimo. */
const SMALLEST = 0.45;

/** Reparte el título, el nombre, la leyenda, el curso, los temas y los datos en el hueco blanco. */
export function drawBody(page: PDFPage, fonts: CertificateFonts, item: PrintableCertificate, showScore: boolean) {
  const { snapshot } = item;
  const { regular, semibold, display } = fonts;
  const hours = snapshot.hours === null ? null : plural(snapshot.hours, "hora", "horas");
  const score = showScore && snapshot.scorePercent !== null ? percentText(snapshot.scorePercent) : null;
  const issued = formatLongDate(item.issuedAt);
  const values = {
    persona: snapshot.personName,
    curso: snapshot.courseTitle,
    horas: hours,
    fecha: issued,
    folio: item.folio,
    calificacion: score
  };
  const title = cleanText(display, fillTemplate(snapshot.template.title, values)).toLocaleUpperCase("es");
  const legend = fillTemplate(snapshot.template.legend, values).split("\n").map((line) => cleanText(regular, line)).filter(Boolean);
  const course = cleanText(display, snapshot.courseTitle);
  const facts: Fact[] = [
    ...(hours ? [{ label: "Duración", value: hours }] : []),
    { label: "Fecha de emisión", value: issued },
    ...(item.validUntil ? [{ label: "Vigente hasta", value: formatLongDate(item.validUntil) }] : []),
    ...(score ? [{ label: "Calificación", value: score }] : [])
  ];

  const compose = (scale: number, shownTopics: number): Block[] => {
    const blocks: Block[] = [];
    if (title) {
      const size = 20 * scale;
      // Entre letras va un aire que wrapText no cuenta.
      blocks.push(
        textBlock(page, balance(display, title, size, TITLE * 0.87), { font: display, size, color: INK.red, spacing: 1.1, leading: 1.15, gap: 0 })
      );
    }
    blocks.push(
      textBlock(page, ["TSC Private Security Consulting otorga el presente diploma a"], {
        font: regular,
        size: 10.5 * scale,
        color: INK.muted,
        leading: 1.4,
        gap: 6
      }),
      nameBlock(page, fonts, snapshot.personName, scale)
    );
    if (legend.length > 0) {
      const size = 11.5 * scale;
      blocks.push(
        textBlock(page, legend.flatMap((line) => balance(regular, line, size, WIDE)), { font: regular, size, color: INK.text, leading: 1.45, gap: 9 })
      );
    }
    const courseSize = 27 * scale;
    blocks.push(
      textBlock(page, balance(display, course, courseSize, NARROW), { font: display, size: courseSize, color: INK.text, leading: 1.1, gap: 5 })
    );
    if (snapshot.topics.length > 0) {
      const size = 9.5 * scale;
      blocks.push(
        textBlock(page, ["TEMAS"], { font: semibold, size: 6.8, color: INK.muted, spacing: 0.7, leading: 1.5, gap: 8 }),
        textBlock(page, topicLines(regular, snapshot.topics, shownTopics, size), {
          font: regular,
          size,
          color: INK.text,
          leading: 1.4,
          gap: 2
        })
      );
    }
    blocks.push(factsBlock(page, fonts, facts));
    return blocks;
  };

  const space = (snapshot.legacy ? BODY.legacyBottom : BODY.bottom) - BODY.top;
  const heightOf = (blocks: Block[]) => blocks.reduce((sum, block) => sum + block.height + block.gap, 0);
  let scale = 1;
  let shown = snapshot.topics.length;
  let blocks = compose(scale, shown);
  // Primero se achica la letra y, si ni así cabe, se resumen los temas.
  while (heightOf(blocks) > space && scale > SMALLEST) {
    if (scale > READABLE || shown <= 1) {
      scale -= 0.04;
    } else {
      shown -= 1;
    }
    blocks = compose(scale, shown);
  }

  const gaps = blocks.reduce((sum, block) => sum + block.gap, 0);
  const air = Math.min(2.1, 1 + Math.max(0, space - heightOf(blocks)) / gaps);
  const used = heightOf(blocks) + gaps * (air - 1);
  let top = BODY.top + Math.max(0, space - used) / 2;
  for (const block of blocks) {
    top += block.gap * air;
    block.draw(top);
    top += block.height;
  }
}
