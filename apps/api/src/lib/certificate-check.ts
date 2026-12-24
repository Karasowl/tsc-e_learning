/**
 * Comprobar una constancia. Lo hace cualquiera, sin cuenta: quien escanea el código QR y
 * quien copia a mano el código o el folio, con las mayúsculas, espacios y guiones que sea.
 */
import { getPrisma } from "@tsc-capacita/db";
import type { CertificateCheck } from "../contract.js";
import { HttpError } from "./http.js";
import { AttemptLimiter } from "./limits.js";
import { certificateCards, certificateSelect } from "./views.js";

/**
 * Un folio se puede adivinar, y los de la plataforma anterior van numerados. Por eso cuentan
 * todos los intentos y no solo los que fallan. El código no se adivina ni gasta intentos: de
 * otro modo, un cliente que escanea cincuenta constancias se quedaría a la mitad.
 */
const folioAttempts = new AttemptLimiter(30, 60 * 60_000);

function countAttempt(ip: string): void {
  try {
    folioAttempts.assertAllowed(ip);
  } catch {
    throw new HttpError(429, "Ya comprobaste muchos folios seguidos. Escanea el código QR de la constancia o escribe su código, que no tienen límite.", {
      code: "TOO_MANY"
    });
  }
  folioAttempts.fail(ip);
}

/** Lo que va después de /verificar/ si pegaron la dirección completa, o todo el texto. */
const written = (text: string) => /\/verificar\/([^/?#\s]+)/i.exec(text)?.[1] ?? text;

/** Solo letras y números, en mayúsculas: "Folio: tsc 20261223-7kq4mx" queda en TSC202612237KQ4MX. */
function certificateKey(text: string): string {
  return written(text)
    .normalize("NFD")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^(FOLIO|CODIGO)/, "");
}

/** Busca por código y, si no es uno, por folio. `ip` es de quién se cuentan los intentos. */
async function findCertificate(text: string, ip: string) {
  const prisma = getPrisma();
  const key = certificateKey(text);
  const dashed = key.replace(/^(.{4})(.{4})(.{4})$/, "$1-$2-$3");
  // Los códigos de versiones anteriores llevan minúsculas y se buscan como vienen.
  const asIs = written(text).replace(/[^\w-]/g, "");
  const exact = await prisma.certificate.findFirst({
    where: { verificationCode: { in: [asIs, dashed] } },
    select: certificateSelect
  });
  if (exact || !key) {
    return exact;
  }
  countAttempt(ip);
  const [found] = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "Certificate"
    WHERE upper(regexp_replace(folio, '[^A-Za-z0-9]', '', 'g')) = ${key}
      OR upper(regexp_replace("verificationCode", '[^A-Za-z0-9]', '', 'g')) = ${key}
    LIMIT 1`;
  return found ? prisma.certificate.findUnique({ where: { id: found.id }, select: certificateSelect }) : null;
}

/** De una revocada solo se dice que lo está: ni de quién era ni de qué curso. */
export async function checkCertificate(text: string, ip: string, now: Date): Promise<CertificateCheck> {
  const row = await findCertificate(text, ip);
  if (!row || row.status === "REVOKED") {
    return { result: row ? "REVOKED" : "NOT_FOUND", certificate: null };
  }
  const [card] = await certificateCards([row], now);
  const { folio, personName, issuedAt, validUntil, hours, topics, signatories, course } = card!;
  return {
    result: row.validUntil && row.validUntil < now ? "EXPIRED" : "VALID",
    certificate: { folio, personName, issuedAt, validUntil, hours, topics, signatories, courseTitle: course.title }
  };
}
