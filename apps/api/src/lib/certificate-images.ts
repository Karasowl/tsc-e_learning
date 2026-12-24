/**
 * Firmas y fondos subidos, ya listos para el papel. Abrir un PNG tarda décimas de segundo, y
 * cuando un grupo termina su curso todos bajan la constancia a la vez. Por eso los últimos se
 * quedan preparados en memoria. El contenido de un archivo no cambia: el que lo sustituye
 * trae otro id.
 */
import { PDFDocument, type PDFEmbeddedPage } from "pdf-lib";
import { oneByOne } from "./one-by-one.js";
import { embedAsset } from "./pdf.js";

const KEPT = 12;
const prepared = new Map<string, Promise<Uint8Array | null>>();
/** Abierta, una imagen de estas ocupa más de cien megas. */
const inTurn = oneByOne();

/** La imagen sola en una hoja de su tamaño. Copiar una hoja a otro documento casi no cuesta. */
async function prepare(assetId: string): Promise<Uint8Array | null> {
  const doc = await PDFDocument.create();
  const image = await embedAsset(doc, assetId);
  if (!image) {
    return null;
  }
  doc.addPage([image.width, image.height]).drawImage(image);
  return doc.save();
}

/** Lo que cada constancia lleva dentro, y lo que le pesa. Null si ya no está o no se puede usar. */
export async function preparedImage(assetId: string): Promise<Uint8Array | null> {
  let pending = prepared.get(assetId);
  if (!pending) {
    pending = inTurn(() => prepare(assetId));
    // Lo que no se pudo abrir no se guarda: a la siguiente se vuelve a intentar.
    const forget = () => prepared.delete(assetId);
    pending.then((bytes) => bytes ?? forget(), forget);
  }
  // La que se acaba de usar pasa al final, y sale la que lleva más tiempo sin usarse.
  prepared.delete(assetId);
  prepared.set(assetId, pending);
  const oldest = prepared.size > KEPT ? prepared.keys().next().value : undefined;
  if (oldest !== undefined) {
    prepared.delete(oldest);
  }
  return pending;
}

/** Lista para dibujarse en ese documento. */
export async function certificateImage(doc: PDFDocument, assetId: string): Promise<PDFEmbeddedPage | null> {
  const bytes = await preparedImage(assetId);
  const [image] = bytes ? await doc.embedPdf(bytes) : [];
  return image ?? null;
}
