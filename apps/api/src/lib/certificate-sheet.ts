/**
 * La hoja de una constancia: carta horizontal, sus letras y cómo se escribe un renglón. Las
 * medidas van en puntos (72 por pulgada) y se cuentan desde arriba de la hoja.
 */
import {
  popGraphicsState,
  pushGraphicsState,
  setCharacterSpacing,
  type PDFDocument,
  type PDFFont,
  type PDFPage,
  type RGB
} from "pdf-lib";
import type { CertificateSnapshot } from "./issue-certificate.js";
import { embedFonts, wrapText } from "./pdf.js";

export const WIDTH = 792;
export const HEIGHT = 612;
export const CENTER = WIDTH / 2;

/** Lo que se imprime. Todo sale de la copia congelada y de los datos con los que se emitió. */
export type PrintableCertificate = {
  snapshot: CertificateSnapshot;
  folio: string;
  verificationCode: string;
  issuedAt: Date;
  validUntil: Date | null;
};

export type CertificateFonts = Awaited<ReturnType<typeof certificateFonts>>;

/**
 * Medir texto es lo más lento de todo el dibujo. Cada palabra se mide una sola vez por
 * documento, y así un lote de cien con textos largos tarda dos segundos y no más de un minuto.
 */
export async function certificateFonts(doc: PDFDocument) {
  const fonts = await embedFonts(doc, ["regular", "semibold", "display", "mono", "script"]);
  for (const font of Object.values(fonts)) {
    const measure = font.widthOfTextAtSize.bind(font);
    const known = new Map<string, number>();
    const widthOf = (word: string) => {
      const width = known.get(word) ?? measure(word, 1);
      known.set(word, width);
      return width;
    };
    font.widthOfTextAtSize = (text, size) => {
      const words = text.split(" ");
      return size * (words.reduce((sum, word) => sum + widthOf(word), 0) + (words.length - 1) * widthOf(" "));
    };
  }
  return fonts;
}

export type TextStyle = { font: PDFFont; size: number; color: RGB; /** Espacio entre letras. */ spacing?: number };

/** Un renglón. `x` es su centro, o su inicio con `left`. */
export function drawLine(page: PDFPage, text: string, x: number, baseline: number, style: TextStyle & { left?: boolean }) {
  const spacing = style.spacing ?? 0;
  const width = style.font.widthOfTextAtSize(text, style.size) + spacing * (text.length - 1);
  page.pushOperators(pushGraphicsState(), setCharacterSpacing(spacing));
  page.drawText(text, {
    x: style.left ? x : x - width / 2,
    y: HEIGHT - baseline,
    size: style.size,
    font: style.font,
    color: style.color
  });
  page.pushOperators(popGraphicsState());
}

/** Renglones parejos: sin una palabra sola al final. */
export function balance(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const lines = wrapText(font, text, size, maxWidth);
  if (lines.length < 2) {
    return lines;
  }
  const even = font.widthOfTextAtSize(text, size) / lines.length;
  for (const slack of [1.04, 1.12, 1.22]) {
    const tighter = even * slack < maxWidth ? wrapText(font, text, size, even * slack) : lines;
    if (tighter.length === lines.length) {
      return tighter;
    }
  }
  return lines;
}
