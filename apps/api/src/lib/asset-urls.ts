/**
 * Dirección de un archivo, lista para ponerse en una imagen o un enlace.
 *
 * Los archivos públicos (portadas, imágenes de clase) llevan dirección fija. Los
 * privados (fotos, firmas, evidencias, documentos del curso) llevan una firma con
 * fecha: quien no la recibió de la API no los puede abrir, y deja de servir sola.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { getConfig } from "./config.js";

const BLOCK_MS = 6 * 60 * 60_000;

function signature(assetId: string, expires: number): string {
  return createHmac("sha256", getConfig().jwtSecret).update(`asset:${assetId}:${expires}`).digest("base64url").slice(0, 32);
}

export type AssetLink = { id: string; private: boolean };

/**
 * Ruta relativa a la API. Sirve de 6 a 12 horas: alcanza para una clase o un turno, y si el
 * enlace de una firma o de una evidencia llega a otras manos, pronto deja de abrir. Cambia
 * cada 6 horas y no a cada rato, para que el teléfono no vuelva a bajar la misma imagen.
 */
export function assetUrl(asset: AssetLink, options: { download?: boolean; now?: Date } = {}): string {
  const params = new URLSearchParams();
  if (asset.private) {
    const now = (options.now ?? new Date()).getTime();
    const expires = (Math.floor(now / BLOCK_MS) + 2) * BLOCK_MS;
    params.set("e", String(expires));
    params.set("s", signature(asset.id, expires));
  }
  if (options.download) {
    params.set("d", "1");
  }
  const query = params.toString();
  return `/assets/${asset.id}/file${query ? `?${query}` : ""}`;
}

/** Igual que assetUrl, pero acepta que no haya archivo. */
export function optionalAssetUrl(asset: AssetLink | null | undefined): string | null {
  return asset ? assetUrl(asset) : null;
}

/** Comprueba la firma de una dirección que llegó de fuera. */
export function assetSignatureValid(assetId: string, expires: unknown, given: unknown, now = new Date()): boolean {
  const expiresAt = Number(expires);
  if (!Number.isFinite(expiresAt) || expiresAt < now.getTime() || typeof given !== "string") {
    return false;
  }
  const expected = Buffer.from(signature(assetId, expiresAt));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Campos que hay que pedir a la base para armar la dirección. */
export const assetLinkSelect = { id: true, private: true } as const;
