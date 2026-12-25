/** La constancia en imagen: la misma hoja del PDF, para verla en la app. Los teléfonos no enseñan un PDF dentro de la página. */
import { PDFiumLibrary } from "@hyzyla/pdfium";
import sharp from "sharp";

/** 1,584 pixeles de ancho: se lee al acercarla con los dedos y pesa poco. */
const SCALE = 2;

/** Encenderla tarda y ocupa memoria, así que se comparte y solo se hace si alguien abre una constancia. */
let library: Promise<PDFiumLibrary> | undefined;

export async function sheetImage(pdf: Uint8Array): Promise<Buffer> {
  library ??= PDFiumLibrary.init();
  const document = await (await library).loadDocument(pdf);
  try {
    const { data } = await document.getPage(0).render({
      scale: SCALE,
      render: ({ data: pixels, width, height }) =>
        sharp(pixels, { raw: { width, height, channels: 4 } })
          .flatten({ background: "#fff" })
          .webp({ quality: 82 })
          .toBuffer()
    });
    return Buffer.from(data);
  } finally {
    document.destroy();
  }
}
