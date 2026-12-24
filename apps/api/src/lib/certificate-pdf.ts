/**
 * La constancia en PDF, una por hoja. La digital, la de imprenta, el lote y la muestra de una
 * plantilla salen de aquí, así que lo que se ve en una se ve en todas.
 */
import {
  PDFDocument,
  PrintScaling,
  fill,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setFillingColor,
  type PDFEmbeddedPage,
  type PDFOperator,
  type PDFPage
} from "pdf-lib";
import QRCode from "qrcode";
import { drawOwnBackground, drawUsualBackground } from "./certificate-background.js";
import { drawBody } from "./certificate-body.js";
import { certificateImage } from "./certificate-images.js";
import {
  CENTER,
  HEIGHT,
  WIDTH,
  balance,
  certificateFonts,
  drawLine,
  type CertificateFonts,
  type PrintableCertificate
} from "./certificate-sheet.js";
import { INK, bundled, cleanText, embedImage, fitSize } from "./pdf.js";
import { getSettings } from "./settings.js";
import { verifyUrl } from "./views.js";

const TSC = "TSC Private Security Consulting";

/** `print` es para firmar a mano: lleva el renglón y el espacio, sin las firmas digitalizadas. */
export type CertificateVariant = "digital" | "print";

export async function renderCertificates(items: PrintableCertificate[], variant: CertificateVariant): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const [fonts, settings, usual] = await Promise.all([
    certificateFonts(doc),
    getSettings(),
    bundled("diploma-fondo-v4.jpg").then((bytes) => embedImage(doc, bytes))
  ]);
  // Cada fondo y cada firma entran una sola vez, aunque salgan en cien hojas.
  const images = new Map<string, Promise<PDFEmbeddedPage | null>>();
  const image = (assetId: string | null) => {
    if (!assetId) {
      return null;
    }
    const pending = images.get(assetId) ?? certificateImage(doc, assetId);
    images.set(assetId, pending);
    return pending;
  };

  for (const item of items) {
    const page = doc.addPage([WIDTH, HEIGHT]);
    const { snapshot } = item;
    const own = snapshot.legacy ? null : await image(snapshot.template.backgroundAssetId);
    if (own) {
      drawOwnBackground(page, own);
    } else if (usual) {
      drawUsualBackground(page, usual, snapshot.legacy ? (variant === "print" ? "NO_STROKES" : "AS_IS") : "NO_SIGNERS");
    }

    const signs = await Promise.all(
      snapshot.signatories.map(async ({ name, jobTitle, signatureAssetId }) => ({
        name,
        jobTitle,
        signature: variant === "digital" ? await image(signatureAssetId) : null
      }))
    );
    if (signs.length === 0 && variant === "print" && !snapshot.legacy) {
      signs.push({ name: "Nombre y firma", jobTitle: TSC, signature: null });
    }
    drawBody(page, fonts, item, settings.certificates.showScore);
    drawSignatures(page, fonts, signs);
    drawCheck(page, fonts, item);
    // Un lote grande tarda segundos: entre hoja y hoja se atiende a los demás.
    await new Promise((resolve) => setImmediate(resolve));
  }

  const only = items.length === 1 ? items[0] : undefined;
  doc.setTitle(only ? `Constancia ${only.folio}` : "Constancias de capacitación", { showInWindowTitleBar: true });
  doc.setAuthor(TSC);
  doc.setCreator(TSC);
  doc.setProducer(TSC);
  doc.setLanguage("es-MX");
  // Se imprime a su tamaño, sin que el programa la encoja para dejar márgenes.
  doc.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  return Buffer.from(await doc.save());
}

// ---------------------------------------------------------------------------
// Firmas
// ---------------------------------------------------------------------------

/** Van entre el sello y el logotipo, sin tocar el listón de abajo. */
const SIGNATURES = { top: 414, bottom: 515, width: 428 };

type Sign = { name: string; jobTitle: string; signature: PDFEmbeddedPage | null };

function drawSignatures(page: PDFPage, fonts: CertificateFonts, signs: Sign[]) {
  if (signs.length === 0) {
    return;
  }
  const { regular, semibold } = fonts;
  const gap = signs.length > 3 ? 10 : 22;
  const column = Math.min(176, (SIGNATURES.width - gap * (signs.length - 1)) / signs.length);
  const captions = signs.map((sign) => {
    const name = cleanText(semibold, sign.name);
    const size = fitSize(semibold, name, 9.2, column, 7.8);
    return {
      name: { lines: balance(semibold, name, size, column), size },
      jobTitle: { lines: balance(regular, cleanText(regular, sign.jobTitle), 7.4, column), size: 7.4 }
    };
  });
  const captionHeight = Math.max(
    ...captions.map(({ name, jobTitle }) => name.lines.length * name.size * 1.2 + jobTitle.lines.length * jobTitle.size * 1.22 + 5)
  );
  const line = Math.min(484, SIGNATURES.bottom - captionHeight);
  const total = column * signs.length + gap * (signs.length - 1);

  signs.forEach((sign, index) => {
    const left = CENTER - total / 2 + index * (column + gap);
    const middle = left + column / 2;
    if (sign.signature) {
      // La firma se monta un poco sobre el renglón, como cuando se firma a mano.
      const box = { width: column - 12, height: line - SIGNATURES.top + 5 };
      const scale = Math.min(box.width / sign.signature.width, box.height / sign.signature.height);
      const width = sign.signature.width * scale;
      page.drawPage(sign.signature, { x: middle - width / 2, y: HEIGHT - line - 5, width, height: sign.signature.height * scale });
    }
    page.drawLine({
      start: { x: left, y: HEIGHT - line },
      end: { x: left + column, y: HEIGHT - line },
      thickness: 0.7,
      color: INK.muted
    });
    const { name, jobTitle } = captions[index]!;
    let baseline = line + 3;
    for (const text of name.lines) {
      baseline += name.size * 1.2;
      drawLine(page, text, middle, baseline - 1, { font: semibold, size: name.size, color: INK.text });
    }
    for (const text of jobTitle.lines) {
      baseline += jobTitle.size * 1.22;
      drawLine(page, text, middle, baseline, { font: regular, size: jobTitle.size, color: INK.muted });
    }
  });
}

// ---------------------------------------------------------------------------
// Para comprobarla
// ---------------------------------------------------------------------------

const QR = { x: 642, top: 300, size: 104 };
/** Margen blanco alrededor del código, en cuadritos. Con menos, muchos teléfonos no lo leen. */
const QUIET = 4;

/** Dibuja el código con rectángulos, para que salga nítido a cualquier tamaño. */
function drawQr(page: PDFPage, text: string) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const unit = QR.size / (modules.size + QUIET * 2);
  const squares: PDFOperator[] = [];
  for (let row = 0; row < modules.size; row += 1) {
    let column = 0;
    while (column < modules.size) {
      const start = column;
      while (column < modules.size && modules.get(row, column)) {
        column += 1;
      }
      if (column > start) {
        const x = QR.x + (QUIET + start) * unit;
        const y = HEIGHT - QR.top - (QUIET + row + 1) * unit;
        squares.push(rectangle(x, y, (column - start) * unit, unit));
      }
      column += 1;
    }
  }
  page.pushOperators(pushGraphicsState(), setFillingColor(INK.text), ...squares, fill(), popGraphicsState());
}

/** El código QR con su folio y, al pie, cómo comprobarla sin teléfono. */
function drawCheck(page: PDFPage, fonts: CertificateFonts, item: PrintableCertificate) {
  // Va sobre blanco para que se lea también encima de un fondo de color.
  page.drawRectangle({ x: QR.x - 8, y: HEIGHT - QR.top - QR.size - 24, width: QR.size + 16, height: QR.size + 24, color: INK.white });
  drawQr(page, verifyUrl(item.verificationCode));
  const middle = QR.x + QR.size / 2;
  const folio = cleanText(fonts.mono, item.folio);
  const bottom = QR.top + QR.size;
  drawLine(page, folio, middle, bottom + 8, { font: fonts.mono, size: fitSize(fonts.mono, folio, 8.4, QR.size + 8), color: INK.text });
  drawLine(page, "Escanea para comprobarla", middle, bottom + 18, { font: fonts.regular, size: 7, color: INK.muted });

  const site = verifyUrl("").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const note = { font: fonts.regular, size: 6.9, color: INK.muted, left: true };
  drawLine(page, `Constancia interna de capacitación de ${TSC}.`, 46, 564, note);
  drawLine(page, `Compruébala en ${site} con el código ${item.verificationCode}`, 46, 573.5, note);
}
