/** Qué constancias alcanza cada quien, cómo se buscan y a quién le falta la suya. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { CertificatesPage, CertificateStage, PendingCertificate } from "../contract.js";
import { can, isAdmin, type AuthContext } from "./auth.js";
import type { PrintableCertificate } from "./certificate-sheet.js";
import { gone, notFound } from "./http.js";
import { buildSnapshot, readSnapshot } from "./issue-certificate.js";
import { personScope } from "./scope.js";
import { normalizeText } from "./search.js";
import { listText } from "./text.js";
import { accreditedWhere } from "./training-status.js";
import {
  certificateSelect,
  certificateStage,
  courseRef,
  courseSelect,
  iso,
  isoOrNull,
  numberOrNull,
  personRef,
  personSelect,
  type CertificateData
} from "./views.js";

/**
 * Las de su gente y las de los cursos que imparte. Vale igual para constancias y para
 * asignaciones: lo que ve pendiente lo puede emitir, y lo que ve emitido, imprimir.
 */
export function certificateScope(auth: AuthContext): Prisma.CertificateWhereInput & Prisma.EnrollmentWhereInput {
  return isAdmin(auth) ? {} : { OR: [{ course: { teacherId: auth.userId } }, { user: personScope(auth) }] };
}

/** La propia o, con permiso de ver expedientes, una de su alcance. Las demás, como si no existieran. */
export async function visibleCertificate(auth: AuthContext, id: string): Promise<CertificateData> {
  const own = { userId: auth.userId };
  const reach = !can(auth, "PEOPLE_VIEW") ? own : isAdmin(auth) ? {} : { OR: [own, certificateScope(auth)] };
  const row = await getPrisma().certificate.findFirst({ where: { AND: [{ id }, reach] }, select: certificateSelect });
  if (!row) {
    throw notFound("No encontramos esa constancia.");
  }
  return row;
}

/**
 * Las que se van a revocar, marcar o imprimir, en el orden en que se pidieron. Si falta una
 * no se hace nada: de un lote incompleto nadie se da cuenta hasta que alguien reclama la suya.
 */
export async function managedCertificates(auth: AuthContext, ids: string[]): Promise<CertificateData[]> {
  const wanted = [...new Set(ids)];
  const rows = await getPrisma().certificate.findMany({
    where: { AND: [{ id: { in: wanted } }, certificateScope(auth)] },
    select: certificateSelect
  });
  if (rows.length < wanted.length) {
    throw notFound(
      wanted.length === 1
        ? "No encontramos esa constancia."
        : "Alguna de esas constancias ya no está. Actualiza la lista y vuelve a elegirlas."
    );
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  return wanted.map((id) => byId.get(id)!);
}

/** Una revocada ya no se imprime ni se entrega. */
export function assertNoneRevoked(rows: CertificateData[]): void {
  const folios = rows.filter((row) => row.status === "REVOKED").map((row) => row.folio);
  if (folios.length > 0) {
    throw gone(
      folios.length === 1
        ? `La constancia ${folios[0]} está revocada. Quítala de la selección.`
        : `Estas constancias están revocadas: ${listText(folios, 4)}. Quítalas de la selección.`,
      "REVOKED"
    );
  }
}

/** Lo que va en el papel. La que entró sin copia se arma como lo hace la API al encender. */
export async function printableCertificate(row: CertificateData): Promise<PrintableCertificate> {
  const { folio, verificationCode, issuedAt, validUntil } = row;
  const snapshot = readSnapshot(row.snapshot) ?? {
    ...(await buildSnapshot(getPrisma(), row)),
    signatories: [],
    legacy: true as const
  };
  return { snapshot, folio, verificationCode, issuedAt, validUntil };
}

// ---------------------------------------------------------------------------
// Buscar
// ---------------------------------------------------------------------------

const NEWEST_FIRST = [{ issuedAt: "desc" }, { id: "desc" }] satisfies Prisma.CertificateOrderByWithRelationInput[];

/** En qué va el papel, y aparte las revocadas. Cada una está en un solo lugar. */
type Place = keyof CertificatesPage["counts"];

const placeOf = (row: Parameters<typeof certificateStage>[0] & Pick<CertificateData, "status">): Place =>
  row.status === "REVOKED" ? "REVOKED" : certificateStage(row);

/** La misma cuenta, dicha como filtro. */
const IN_PLACE = {
  ISSUED: { status: "ISSUED", printedAt: null, signedAt: null, deliveredAt: null },
  PRINTED: { status: "ISSUED", printedAt: { not: null }, signedAt: null, deliveredAt: null },
  SIGNED: { status: "ISSUED", signedAt: { not: null }, deliveredAt: null },
  DELIVERED: { status: "ISSUED", deliveredAt: { not: null } },
  REVOKED: { status: "REVOKED" }
} satisfies Record<Place, Prisma.CertificateWhereInput>;
const PLACES: Place[] = ["ISSUED", "PRINTED", "SIGNED", "DELIVERED", "REVOKED"];

type Search = { search?: string | undefined; stage?: CertificateStage | undefined; status?: CertificateData["status"] | undefined };

/** Una página de la lista, de la más nueva a la más vieja, y cuántas hay en cada paso con los demás filtros. */
export async function findCertificates(
  where: Prisma.CertificateWhereInput,
  { search, stage, status }: Search,
  { skip, take }: { skip: number; take: number }
): Promise<{ rows: CertificateData[]; total: number; counts: CertificatesPage["counts"] }> {
  const { certificate } = getPrisma();
  // Por imprimir, firmar o entregar solo están las que valen.
  const shown = PLACES.filter((place) => (!stage || place === stage) && (!status || (place === "REVOKED") === (status === "REVOKED")));
  const counts: CertificatesPage["counts"] = { ISSUED: 0, PRINTED: 0, SIGNED: 0, DELIVERED: 0, REVOKED: 0 };
  let rows: CertificateData[];
  if (search) {
    // Un nombre común o un curso que todos llevan encuentra miles, más de los que admite una
    // consulta de la base. Por eso se cruzan aquí y se piden completas solo las de la página.
    const [allowed, matching] = await Promise.all([
      certificate.findMany({
        where,
        select: { id: true, status: true, printedAt: true, signedAt: true, deliveredAt: true },
        orderBy: NEWEST_FIRST
      }),
      certificatesMatching(search)
    ]);
    const found = allowed.filter((row) => matching.has(row.id)).map((row) => ({ id: row.id, place: placeOf(row) }));
    found.forEach(({ place }) => (counts[place] += 1));
    const page = found.filter(({ place }) => shown.includes(place)).slice(skip, skip + take);
    rows = await certificate.findMany({
      where: { id: { in: page.map((row) => row.id) } },
      select: certificateSelect,
      orderBy: NEWEST_FIRST
    });
  } else {
    [rows] = await Promise.all([
      certificate.findMany({
        where: { AND: [where, { OR: shown.map((place) => IN_PLACE[place]) }] },
        select: certificateSelect,
        orderBy: NEWEST_FIRST,
        skip,
        take
      }),
      ...PLACES.map(async (place) => {
        counts[place] = await certificate.count({ where: { AND: [where, IN_PLACE[place]] } });
      })
    ]);
  }
  return { rows, total: shown.reduce((sum, place) => sum + counts[place], 0), counts };
}

/**
 * Por persona, folio, código o curso, con las palabras en cualquier orden: "ana accesos"
 * encuentra la de Ana de Control de accesos. Cuentan los nombres de hoy y los del papel, porque
 * quien busca puede tener enfrente cualquiera de los dos.
 */
async function certificatesMatching(search: string): Promise<Set<string>> {
  const patterns = normalizeText(search)
    .split(" ")
    .slice(0, 6)
    .map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`);
  const rows = await getPrisma().$queryRaw<Array<{ id: string }>>`
    SELECT certificate.id
    FROM "Certificate" certificate
    JOIN "User" person ON person.id = certificate."userId"
    JOIN "Course" course ON course.id = certificate."courseId"
    WHERE translate(
      lower(concat_ws(' ',
        person."displayName", certificate.snapshot ->> 'personName', person."employeeCode",
        course.title, certificate.snapshot ->> 'courseTitle',
        certificate.folio, replace(certificate.folio, '-', ''), certificate."verificationCode"
      )),
      'áéíóúüñàèìòù', 'aeiouunaeiou'
    ) LIKE ALL (${patterns})`;
  return new Set(rows.map((row) => row.id));
}

// ---------------------------------------------------------------------------
// Pendientes
// ---------------------------------------------------------------------------

const MAX_PENDING = 500;

/**
 * Acreditados y vigentes, en cursos con la constancia encendida, que no tienen una que valga de
 * la vuelta que acreditaron. Salen primero los que llevan más tiempo esperando.
 */
export async function pendingCertificates(auth: AuthContext, now: Date): Promise<PendingCertificate[]> {
  const prisma = getPrisma();
  // Quien renueva sigue acreditado con la última vuelta que terminó, la misma que certifica
  // issueCertificate. Una prueba comprueba que lo que sale aquí se pueda emitir.
  const without = await prisma.$queryRaw<Array<{ id: string; folio: string | null; reason: string | null; date: Date | null }>>`
    SELECT enrollment.id, revoked.folio, revoked."revokeReason" AS reason, revoked."revokedAt" AS date
    FROM "Enrollment" enrollment
    JOIN "Course" course ON course.id = enrollment."courseId" AND course."certificateEnabled"
    CROSS JOIN LATERAL (
      SELECT CASE
        WHEN enrollment.status = 'COMPLETED' OR enrollment."completedAt" IS NOT NULL THEN enrollment.cycle
        ELSE coalesce((
          SELECT max(past.cycle) FROM "EnrollmentCycle" past
          WHERE past."userId" = enrollment."userId" AND past."courseId" = enrollment."courseId"
            AND past."completedAt" IS NOT NULL
        ), enrollment.cycle)
      END AS cycle
    ) accredited
    LEFT JOIN LATERAL (
      SELECT certificate.folio, certificate."revokeReason", certificate."revokedAt" FROM "Certificate" certificate
      WHERE certificate."userId" = enrollment."userId"
        AND certificate."courseId" = enrollment."courseId"
        AND certificate.status = 'REVOKED'
        AND certificate.cycle = accredited.cycle
      ORDER BY certificate."revokedAt" DESC NULLS LAST, certificate.id
      LIMIT 1
    ) revoked ON true
    WHERE (enrollment.status = 'COMPLETED' OR enrollment."accreditedAt" IS NOT NULL)
      AND NOT EXISTS (
        SELECT 1 FROM "Certificate" certificate
        WHERE certificate."userId" = enrollment."userId"
          AND certificate."courseId" = enrollment."courseId"
          AND certificate.status = 'ISSUED'
          AND certificate.cycle = accredited.cycle
      )
    ORDER BY enrollment."accreditedAt", enrollment.id
    LIMIT 20000`;
  const revoked = new Map(
    without.flatMap(({ id, folio, reason, date }) => (folio === null ? [] : [[id, { folio, reason, date: isoOrNull(date) }] as const]))
  );
  const rows = await prisma.enrollment.findMany({
    where: {
      AND: [
        { id: { in: without.map((row) => row.id) } },
        accreditedWhere(now),
        certificateScope(auth),
        { user: { status: { not: "DISABLED" } } }
      ]
    },
    orderBy: [{ accreditedAt: "asc" }, { id: "asc" }],
    take: MAX_PENDING,
    select: {
      id: true,
      enrolledAt: true,
      completedAt: true,
      accreditedAt: true,
      scorePercent: true,
      user: { select: personSelect },
      course: { select: courseSelect }
    }
  });
  return rows.map((row) => ({
    person: personRef(row.user),
    course: courseRef(row.course),
    completedAt: iso(row.accreditedAt ?? row.completedAt ?? row.enrolledAt),
    scorePercent: numberOrNull(row.scorePercent),
    revoked: revoked.get(row.id) ?? null
  }));
}
