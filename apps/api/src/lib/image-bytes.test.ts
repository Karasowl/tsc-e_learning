import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { jpg, png, pngChunk } from "../test/images.js";
import { imageProblem, imageSize, soundPng } from "./image-bytes.js";
import { bundled, embedImage } from "./pdf.js";

const MARK = 8;
const HEADER = 25;

test("las medidas salen de los bytes, y de lo que no es imagen no sale nada", async () => {
  assert.deepEqual(imageSize(png(320, 90).bytes), { width: 320, height: 90 });
  assert.deepEqual(imageSize(jpg(3300, 2550).bytes), { width: 3300, height: 2550 });
  assert.equal(imageSize(await bundled("diploma-fondo-v4.jpg"))?.width, 1768);
  for (const bytes of [Buffer.alloc(0), Buffer.from("%PDF-1.7"), png(0, 90).bytes, jpg(900, 700).bytes.subarray(0, 22)]) {
    assert.equal(imageSize(bytes), null);
  }
});

/** Un WebP hasta donde vienen sus medidas, en cualquiera de sus tres formas. */
function webp(form: "VP8 " | "VP8L" | "VP8X", width: number, height: number): Buffer {
  const bytes = Buffer.alloc(40);
  bytes.write("RIFF", 0, "latin1");
  bytes.write(`WEBP${form}`, 8, "latin1");
  if (form === "VP8 ") {
    bytes.writeUInt16LE(width, 26);
    bytes.writeUInt16LE(height, 28);
  } else if (form === "VP8L") {
    bytes.writeUInt32LE(((height - 1) << 14) | (width - 1), 21);
  } else {
    bytes.writeUIntLE(width - 1, 24, 3);
    bytes.writeUIntLE(height - 1, 27, 3);
  }
  return bytes;
}

test("una imagen que pesa poco y mide demasiado no se acepta, sea del tipo que sea", () => {
  const gif = (width: number, height: number) => {
    const bytes = Buffer.from("GIF89a0000");
    bytes.writeUInt16LE(width, 6);
    bytes.writeUInt16LE(height, 8);
    return bytes;
  };
  const sized = png(10, 10).bytes;
  sized.writeUInt32BE(23_000, 16);
  sized.writeUInt32BE(23_000, 20);
  for (const make of [gif, ...(["VP8 ", "VP8L", "VP8X"] as const).map((form) => (width: number, height: number) => webp(form, width, height))]) {
    assert.deepEqual(imageSize(make(1600, 900)), { width: 1600, height: 900 });
    assert.equal(imageProblem(make(6000, 4000)), null);
    assert.match(imageProblem(make(16_000, 16_000)) ?? "", /demasiado grande/);
  }
  assert.match(imageProblem(sized) ?? "", /demasiado grande/);
  assert.match(imageProblem(jpg(23_000, 23_000).bytes) ?? "", /demasiado grande/);
  assert.match(imageProblem(Buffer.from("ffd8ffe0", "hex")) ?? "", /No pudimos abrir/);
});

// La librería que abre los PNG se queda en un ciclo sin fin con varios de estos, y con ella toda la API.
test("un PNG dañado, tramposo o desmedido se deja fuera sin atorar nada", { timeout: 20_000 }, async () => {
  const whole = png(600, 200).bytes;
  const mark = whole.subarray(0, MARK);
  const header = whole.subarray(MARK, MARK + HEADER);
  const pixels = whole.subarray(MARK + HEADER);
  const huge = png(10, 10).bytes;
  huge.writeUInt32BE(60_000, 16);
  huge.writeUInt32BE(60_000, 20);
  // 16 bits en cada uno de sus cuatro colores: abierto ocupa 100 MB.
  const deep = png(4000, 3090).bytes;
  deep.set([16, 6], 24);
  const end = pngChunk("IEND", Buffer.alloc(0));
  const damaged = {
    "cortado en los datos": whole.subarray(0, 60),
    "sin final": whole.subarray(0, whole.length - 12),
    "con los datos incompletos": Buffer.concat([mark, header, pngChunk("IDAT", deflateSync(Buffer.alloc(600 * 200)).subarray(0, 20)), end]),
    "con menos renglones de los que dice": Buffer.concat([mark, header, pngChunk("IDAT", deflateSync(Buffer.alloc(900))), end]),
    "con más datos de los que dice": Buffer.concat([mark, header, pngChunk("IDAT", deflateSync(Buffer.alloc(50_000_000))), end]),
    "con dos encabezados": Buffer.concat([mark, header, huge.subarray(MARK, MARK + HEADER), pixels]),
    "sin datos": Buffer.concat([mark, header, end]),
    desmedido: huge,
    "con el doble de color": deep
  };
  const doc = await PDFDocument.create();
  for (const [reason, bytes] of Object.entries(damaged)) {
    assert.equal(await embedImage(doc, bytes), null, reason);
  }
  // Un comentario mal escrito no estorba: se quita, y la imagen sale.
  const commented = Buffer.concat([mark, header, pixels.subarray(0, -12), pngChunk("iTXt", Buffer.from("sin ceros")), end]);
  assert.deepEqual(await soundPng(commented), whole);
  assert.equal((await embedImage(doc, commented))?.width, 600);
});
