/** Si los correos y los avisos al teléfono están saliendo, cuánto ocupan los archivos y si las constancias siguen intactas. */
import { getPrisma } from "@tsc-capacita/db";
import type { SystemStatus } from "../contract.js";
import { getConfig } from "./config.js";
import { emailEnabled } from "./email.js";
import { certificateSeal, readSnapshot } from "./issue-certificate.js";
import { isoOrNull } from "./views.js";

/**
 * Vuelve a calcular el sello de cada constancia vigente. No coincide si alguien cambió sus datos
 * por fuera de la app, o si cambió la llave con la que se sellan (SEAL_SECRET).
 */
async function certificatesIntact(): Promise<SystemStatus["certificates"]> {
  const rows = await getPrisma().certificate.findMany({
    where: { status: "ISSUED" },
    select: { folio: true, verificationCode: true, issuedAt: true, validUntil: true, snapshot: true, seal: true }
  });
  const altered = rows.filter((row) => {
    const snapshot = readSnapshot(row.snapshot);
    return !snapshot || certificateSeal({ ...row, snapshot }) !== row.seal;
  });
  return { issued: rows.length, altered: altered.length };
}

export async function systemStatus(): Promise<SystemStatus> {
  const prisma = getPrisma();
  const [certificates, mails, lastSent, devices, pushes, files, people] = await Promise.all([
    certificatesIntact(),
    prisma.notificationLog.groupBy({ by: ["status"], where: { status: { in: ["PENDING", "FAILED"] } }, _count: { _all: true } }),
    prisma.notificationLog.findFirst({ where: { status: "SENT" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.pushSubscription.count(),
    prisma.notification.count({ where: { pushAt: { not: null }, pushedAt: null } }),
    prisma.asset.aggregate({ _count: { _all: true }, _sum: { sizeBytes: true } }),
    prisma.user.groupBy({ by: ["status"], _count: { _all: true } })
  ]);
  const mail = (status: string) => mails.find((row) => row.status === status)?._count._all ?? 0;
  const count = (status: string) => people.find((row) => row.status === status)?._count._all ?? 0;
  return {
    email: { ready: emailEnabled(), pending: mail("PENDING"), failed: mail("FAILED"), lastSentAt: isoOrNull(lastSent?.createdAt) },
    push: { ready: getConfig().push !== null, devices, pending: pushes },
    files: { count: files._count._all, bytes: Number(files._sum.sizeBytes ?? 0) },
    people: { active: count("ACTIVE"), invited: count("INVITED"), disabled: count("DISABLED") },
    certificates
  };
}
