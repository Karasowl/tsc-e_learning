/** El fondo de la constancia: el de siempre, que viene con la API, o uno subido por TSC. */
import { clip, endPath, popGraphicsState, pushGraphicsState, rectangle, type PDFEmbeddedPage, type PDFImage, type PDFPage } from "pdf-lib";
import { HEIGHT, WIDTH } from "./certificate-sheet.js";
import { INK } from "./pdf.js";

/** Uno propio llena la hoja sin deformarse. Lo que sobra se sale por igual de los dos lados. */
export function drawOwnBackground(page: PDFPage, image: PDFEmbeddedPage) {
  const scale = Math.max(WIDTH / image.width, HEIGHT / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  page.drawPage(image, { x: (WIDTH - width) / 2, y: (HEIGHT - height) / 2, width, height });
}

/** Partes del fondo de siempre, en sus propios pixeles: izquierda, arriba, derecha y abajo. */
const SIGNERS = [585, 815, 1170, 1095] as const;
const STROKES = [585, 858, 1170, 1010] as const;
/** Entre estas dos alturas solo hay blanco y el marco. */
const MIDDLE = { from: 500, to: 815 };

/**
 * El de siempre es más bajo que una hoja carta. Para no recortarlo ni deformarlo, su parte de
 * arriba y la de abajo se pegan a las orillas y se estira solo la franja de en medio.
 *
 * Trae incrustadas dos firmas. Las constancias de la plataforma anterior salieron con ellas
 * y las conservan (AS_IS), o sin los trazos si se van a firmar a mano (NO_STROKES). En las
 * nuevas se tapan completas (NO_SIGNERS), porque llevan sus propias firmas.
 */
export function drawUsualBackground(page: PDFPage, image: PDFImage, signers: "AS_IS" | "NO_STROKES" | "NO_SIGNERS") {
  const scale = WIDTH / image.width;
  const fromBottom = (pixels: number) => HEIGHT - (image.height - pixels) * scale;
  const top = MIDDLE.from * scale;
  const bottom = fromBottom(MIDDLE.to);
  const stretched = (bottom - top) / (MIDDLE.to - MIDDLE.from);

  const strip = (from: number, to: number, placedTop: number, height: number) => {
    page.pushOperators(pushGraphicsState(), rectangle(0, HEIGHT - to, WIDTH, to - from), clip(), endPath());
    page.drawImage(image, { x: 0, y: HEIGHT - placedTop - height, width: WIDTH, height });
    page.pushOperators(popGraphicsState());
  };
  // La de en medio va primero y se pasa un punto de cada lado, para que no se note la unión.
  strip(top - 1, bottom + 1, top - MIDDLE.from * stretched, image.height * stretched);
  strip(0, top, 0, image.height * scale);
  strip(bottom, HEIGHT, fromBottom(0), image.height * scale);

  if (signers !== "AS_IS") {
    const [left, up, right, down] = signers === "NO_SIGNERS" ? SIGNERS : STROKES;
    page.drawRectangle({
      x: left * scale,
      y: HEIGHT - fromBottom(down),
      width: (right - left) * scale,
      height: (down - up) * scale,
      color: INK.white
    });
  }
}
