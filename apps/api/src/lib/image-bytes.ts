/** Lo que se sabe de una imagen por sus bytes, sin abrirla. No toca la base ni el disco. */
import { promisify } from "node:util";
import { inflate } from "node:zlib";

const unzip = promisify(inflate);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** El encabezado es siempre lo primero después de la marca, con el ancho y el alto en su lugar fijo. */
const HEADER = { at: 8, width: 16, height: 20, depth: 24, color: 25 };

const toBuffer = (image: Uint8Array) => Buffer.from(image.buffer, image.byteOffset, image.byteLength);
const chunkType = (bytes: Buffer, at: number) => bytes.toString("latin1", at + 4, at + 8);

type Size = { width: number; height: number };

/** Medidas de un PNG, JPG, GIF o WebP. Null si es de otro tipo o no las trae. */
export function imageSize(image: Uint8Array): Size | null {
  const bytes = toBuffer(image);
  if (bytes.length > HEADER.color && bytes.subarray(0, 8).equals(PNG) && chunkType(bytes, HEADER.at) === "IHDR") {
    return positive(bytes.readUInt32BE(HEADER.width), bytes.readUInt32BE(HEADER.height));
  }
  if (bytes.length >= 10 && bytes.toString("latin1", 0, 4) === "GIF8") {
    return positive(bytes.readUInt16LE(6), bytes.readUInt16LE(8));
  }
  if (bytes.length >= 30 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") {
    return webpSize(bytes);
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }
  // Un JPG es una fila de segmentos con su largo. Las medidas van en el que describe la
  // imagen, después de los datos de la cámara y del perfil de color.
  let offset = 2;
  while (offset + 9 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1]!;
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return positive(bytes.readUInt16BE(offset + 7), bytes.readUInt16BE(offset + 5));
    }
    offset += 2 + bytes.readUInt16BE(offset + 2);
  }
  return null;
}

const positive = (width: number, height: number): Size | null => (width > 0 && height > 0 ? { width, height } : null);

/** Hay tres formas de guardar un WebP, y cada una anota sus medidas en otro lugar. Dos de ellas anotan uno menos. */
function webpSize(bytes: Buffer): Size | null {
  switch (bytes.toString("latin1", 12, 16)) {
    case "VP8 ":
      return positive(bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff);
    case "VP8L": {
      const packed = bytes.readUInt32LE(21);
      return { width: (packed & 0x3fff) + 1, height: ((packed >> 14) & 0x3fff) + 1 };
    }
    case "VP8X":
      return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
    default:
      return null;
  }
}

/**
 * Lo más que puede medir una imagen que se va a ver en pantalla. Abierta ocupa cuatro bytes
 * por pixel, y una de 60 KB puede medir 500 millones: trabaría el teléfono de quien la vea.
 * Aquí cabe la foto de una cámara de 24 megapixeles.
 */
const MAX_ON_SCREEN = 25_000_000;

/** Por qué no se puede usar esta imagen, o null si está bien. */
export function imageProblem(image: Uint8Array): string | null {
  const size = imageSize(image);
  if (!size) {
    return "No pudimos abrir esa imagen. Vuelve a guardarla y súbela otra vez.";
  }
  return size.width * size.height > MAX_ON_SCREEN
    ? "Esa imagen es demasiado grande y trabaría algunos teléfonos. Guárdala más chica y súbela otra vez."
    : null;
}

/** Lo más que puede medir un PNG que va en un documento: una hoja carta de 4000 de ancho, que es más de lo que imprime una impresora. */
export const MAX_ON_PAPER = 13_000_000;
/** Y lo más que puede ocupar abierto. Con 16 bits por color, los mismos pixeles ocupan el doble. */
const MAX_OPEN_BYTES = 64 * 1024 * 1024;
/** Cuántos valores lleva cada pixel según el tipo de color que declara el archivo. */
const CHANNELS = new Map([[0, 1], [2, 3], [3, 1], [4, 2], [6, 4]]);
/** Lo único que hace falta para dibujarlo. Comentarios, animaciones y demás se quitan. */
const NEEDED = ["IHDR", "PLTE", "tRNS", "IDAT", "IEND"];

/**
 * El PNG listo para abrirse, o null si está dañado o es desmedido.
 *
 * Quien lo abre para ponerlo en un documento no revisa nada: con uno cortado a la mitad se
 * queda dando vueltas para siempre, y mientras tanto la API no le responde a nadie. Por eso
 * antes se comprueba que esté completo y que sus datos se puedan descomprimir.
 */
export async function soundPng(image: Uint8Array): Promise<Buffer | null> {
  const bytes = toBuffer(image);
  const size = imageSize(bytes);
  const bits = (bytes[HEADER.depth] ?? 0) * (CHANNELS.get(bytes[HEADER.color] ?? -1) ?? 0);
  const row = size ? Math.ceil((size.width * bits) / 8) : 0;
  if (!size || bits === 0 || size.width * size.height > MAX_ON_PAPER || row * size.height > MAX_OPEN_BYTES) {
    return null;
  }
  const kept = [bytes.subarray(0, HEADER.at)];
  const data: Buffer[] = [];
  let offset = HEADER.at;
  let type = "";
  while (type !== "IEND") {
    const end = offset + 12 <= bytes.length ? offset + 12 + bytes.readUInt32BE(offset) : Infinity;
    type = chunkType(bytes, offset);
    // Un segundo encabezado cambiaría las medidas que ya se revisaron.
    if (end > bytes.length || (type === "IHDR" && offset !== HEADER.at)) {
      return null;
    }
    if (NEEDED.includes(type)) {
      kept.push(bytes.subarray(offset, end));
    }
    if (type === "IDAT") {
      data.push(bytes.subarray(offset + 8, end - 4));
    }
    offset = end;
  }
  // El doble alcanza para cualquier forma válida de guardar esos pixeles.
  const pixels = await unzip(Buffer.concat(data), { maxOutputLength: (row + 1) * size.height * 2 + 64 }).catch(() => null);
  return pixels && pixels.length >= row * size.height ? Buffer.concat(kept) : null;
}
