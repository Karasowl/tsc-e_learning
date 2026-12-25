/** Lo que trae dibujado cada hoja de un PDF, para comparar dos documentos o buscar algo en uno. */
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";

export async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
    return (
      streams
        .map((stream) => (stream instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1") : ""))
        .join("\n")
        // Cada documento le pone otro número a sus letras y a sus imágenes.
        .replace(/\/([A-Za-z]+(?:-[A-Za-z]+)*)-\d+/g, "/$1")
    );
  });
}

/** Cuántas imágenes subidas (firmas, fondos) lleva una hoja. */
export const uploadedImages = (page: string): number => (page.match(/\/EmbeddedPdfPage Do/g) ?? []).length;
