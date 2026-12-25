/**
 * Emisión de constancias. Un solo camino para la que sale sola al acreditar y para la
 * que emite una persona: los datos quedan congelados, con folio, código y sello.
 */
import { createHmac, randomInt } from "node:crypto";
import type { Certificate } from "@prisma/client";
import type { TemplateBody } from "../contract.js";
import { readTemplate } from "./certificate-template.js";
import { getConfig } from "./config.js";
import { COURSE_SECTIONS } from "./course-templates.js";
import { LEDGER_SOURCE, XP_CERTIFICATE_ISSUED, ledgerSourceId, totalXp } from "./gamification.js";
import type { Db } from "./notify.js";
import { addLocalMonths, endOfLocalDay, localDayKey } from "./time.js";

/** Lo que dice el papel, tal como quedó el día que se emitió. */
export type CertificateSnapshot = {
  format: 1;
  personName: string;
  employeeCode: string | null;
  courseTitle: string;
  courseVersion: number;
  hours: number | null;
  topics: string[];
  scorePercent: number | null;
  instructorName: string | null;
  /** Firma primero quien capacitó y después los firmantes activos, que son tres cuando mucho. */
  signatories: Array<{ name: string; jobTitle: string; signatureAssetId: string | null }>;
  /** Texto y fondo con los que salió. Cambiar la plantilla no cambia lo que ya se entregó. */
  template: TemplateBody;
  /** Emitida antes de guardar estos datos. Se imprime con el fondo de entonces, que ya trae las firmas. */
  legacy?: true;
};

/** Lee lo congelado en una constancia. Null en las de antes, que no lo guardaban. */
export function readSnapshot(value: unknown): CertificateSnapshot | null {
  const record = value && typeof value === "object" && !Array.isArray(value) ? (value as Partial<CertificateSnapshot>) : null;
  if (!record || typeof record.personName !== "string" || typeof record.courseTitle !== "string") {
    return null;
  }
  return {
    format: 1,
    personName: record.personName,
    employeeCode: record.employeeCode ?? null,
    courseTitle: record.courseTitle,
    courseVersion: record.courseVersion ?? 1,
    hours: record.hours ?? null,
    topics: Array.isArray(record.topics) ? record.topics : [],
    scorePercent: record.scorePercent ?? null,
    instructorName: record.instructorName ?? null,
    signatories: Array.isArray(record.signatories) ? record.signatories : [],
    template: readTemplate(record.template),
    ...(record.legacy === true ? { legacy: true as const } : {})
  };
}

// Sin 0, O, 1, I ni L: se dictan por teléfono y se copian a mano.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function randomCode(length: number): string {
  return Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}

/** TSC-20261223-7KQ4MX. La fecha es la de México. */
export function newFolio(issuedAt: Date): string {
  return `TSC-${localDayKey(issuedAt).replaceAll("-", "")}-${randomCode(6)}`;
}

/** 7KQ4-MX2P-9RTW, el código que se teclea para comprobar la constancia. */
export function newVerificationCode(): string {
  return [randomCode(4), randomCode(4), randomCode(4)].join("-");
}

/** Sello digital: solo la API lo puede calcular, y cambia si cambia cualquier dato. */
export function certificateSeal(input: {
  folio: string;
  verificationCode: string;
  issuedAt: Date;
  validUntil: Date | null;
  snapshot: CertificateSnapshot;
}): string {
  const text = JSON.stringify([
    input.folio,
    input.verificationCode,
    input.issuedAt.toISOString(),
    input.validUntil?.toISOString() ?? null,
    input.snapshot.personName,
    input.snapshot.courseTitle,
    input.snapshot.courseVersion,
    input.snapshot.hours,
    input.snapshot.topics,
    input.snapshot.scorePercent,
    input.snapshot.signatories.map(({ name, jobTitle }) => [name, jobTitle])
  ]);
  return createHmac("sha256", getConfig().sealSecret).update(`constancia:${text}`).digest("base64url");
}

/** Hasta cuándo vale una acreditación ganada en `from`. Vacío: no caduca. */
export function validUntil(from: Date, validityMonths: number | null): Date | null {
  return validityMonths ? endOfLocalDay(addLocalMonths(from, validityMonths)) : null;
}

/** Horas que se acreditan: las que puso quien armó el curso o las que suman las clases, de media en media. */
export function certificateHours(explicit: number | null, courseSeconds: number | null, lessonSeconds: number): number | null {
  if (explicit !== null) {
    return explicit;
  }
  const seconds = courseSeconds || lessonSeconds;
  return seconds > 0 ? Math.max(0.5, Math.round(seconds / 1800) / 2) : null;
}

/** Arma lo que dirá el papel con los datos de hoy. */
export async function buildSnapshot(tx: Db, input: { userId: string; courseId: string }): Promise<CertificateSnapshot> {
  const [person, course, enrollment, usual] = await Promise.all([
    tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { displayName: true, employeeCode: true } }),
    tx.course.findUniqueOrThrow({
      where: { id: input.courseId },
      select: {
        title: true,
        version: true,
        durationSec: true,
        certificateHours: true,
        teacherId: true,
        modules: { select: { title: true }, orderBy: { position: "asc" } },
        // La posición de una clase se cuenta dentro de su módulo.
        lessons: { select: { title: true, durationSec: true }, orderBy: [{ module: { position: "asc" } }, { position: "asc" }] },
        templateLinks: { select: { template: { select: { body: true } } }, take: 1 },
        signatoryLinks: { select: { signatory: true }, orderBy: { position: "asc" } }
      }
    }),
    tx.enrollment.findUnique({
      where: { userId_courseId: { userId: input.userId, courseId: input.courseId } },
      select: { scorePercent: true, trainedById: true }
    }),
    tx.signatory.findMany({ where: { active: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], take: 3 })
  ]);
  // Un curso con firmantes propios sale con ellos y no con los de siempre.
  const own = course.signatoryLinks.map((link) => link.signatory);
  const signatories = own.length > 0 ? own : usual;
  // Quien le dio la capacitación en sitio o, si no la hubo, quien imparte el curso. Nadie firma la suya.
  const trainerId = enrollment?.trainedById ?? course.teacherId;
  const trainer = trainerId && trainerId !== input.userId
    ? await tx.user.findUnique({
        where: { id: trainerId },
        select: { displayName: true, jobTitle: true, jobProfile: { select: { name: true } }, signatureAssetId: true }
      })
    : null;
  const signs = [
    ...(trainer
      ? [
          {
            name: trainer.displayName,
            jobTitle: trainer.jobProfile?.name ?? trainer.jobTitle ?? "Instructor",
            signatureAssetId: trainer.signatureAssetId
          }
        ]
      : []),
    ...signatories.filter((item) => item.name !== trainer?.displayName)
  ];

  // Con uno o dos módulos, los nombres de las clases dicen más que los de los módulos. Los de
  // costumbre no cuentan: "Desarrollo" no le dice a nadie qué aprendió la persona.
  const modules = course.modules.filter((module) => !COURSE_SECTIONS.includes(module.title));
  const titles = modules.length > 2 ? modules : course.lessons;
  return {
    format: 1,
    personName: person.displayName,
    employeeCode: person.employeeCode,
    courseTitle: course.title,
    courseVersion: course.version,
    hours: certificateHours(
      course.certificateHours === null ? null : Number(course.certificateHours),
      course.durationSec,
      course.lessons.reduce((sum, lesson) => sum + (lesson.durationSec ?? 0), 0)
    ),
    // Los que no quepan en el papel se resumen al dibujarlo, y al comprobarla salen todos.
    topics: titles.map((item) => item.title).slice(0, 40),
    scorePercent: enrollment?.scorePercent == null ? null : Number(enrollment.scorePercent),
    instructorName: trainer?.displayName ?? null,
    signatories: signs.map(({ name, jobTitle, signatureAssetId }) => ({ name, jobTitle, signatureAssetId })),
    template: readTemplate(course.templateLinks[0]?.template.body)
  };
}

/**
 * Vuelta con la que está acreditada: la de ahora si ya la terminó, aunque después haya quedado
 * en pausa. Mientras renueva es la anterior: si se tomara la que lleva a medias, al terminarla
 * ya habría una constancia y nunca saldría la nueva.
 */
async function accreditedCycle(
  tx: Db,
  input: { userId: string; courseId: string },
  enrollment: { status: string; cycle: number; completedAt: Date | null }
): Promise<number> {
  if (enrollment.status === "COMPLETED" || enrollment.completedAt !== null) {
    return enrollment.cycle;
  }
  const last = await tx.enrollmentCycle.findFirst({
    where: { userId: input.userId, courseId: input.courseId, completedAt: { not: null } },
    orderBy: { cycle: "desc" },
    select: { cycle: true }
  });
  return last?.cycle ?? enrollment.cycle;
}

export type IssueResult =
  | { outcome: "ISSUED" | "ALREADY"; certificate: Certificate; xpDelta: number; xpTotal: number }
  /** Hubo una y se revocó. Solo una persona con permiso puede volver a emitirla. */
  | { outcome: "REVOKED_BEFORE"; certificate: Certificate };

/**
 * Emite la constancia de la vuelta que la persona acreditó. Hay que llamarla dentro de
 * una transacción. No comprueba si acreditó: eso lo decide quien llama.
 *
 * `issuedById` vacío es la emisión automática, que no sustituye a una revocada. La que
 * emite una persona sí: sale otra con folio nuevo y la revocada se queda revocada.
 */
export async function issueCertificate(
  tx: Db,
  input: { userId: string; courseId: string; issuedById: string | null; now: Date }
): Promise<IssueResult> {
  // Dos emisiones a la vez de la misma persona y curso se forman aquí, una tras otra.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`constancia:${input.userId}:${input.courseId}`}, 0))`;

  const enrollment = await tx.enrollment.findUnique({
    where: { userId_courseId: { userId: input.userId, courseId: input.courseId } },
    select: { status: true, cycle: true, completedAt: true, accreditedAt: true, accreditedUntil: true }
  });
  const cycle = enrollment ? await accreditedCycle(tx, input, enrollment) : 1;
  const existing = await tx.certificate.findFirst({
    where: { userId: input.userId, courseId: input.courseId, cycle },
    orderBy: [{ status: "asc" }, { issuedAt: "desc" }]
  });
  if (existing?.status === "ISSUED") {
    return { outcome: "ALREADY", certificate: existing, xpDelta: 0, xpTotal: await totalXp(tx, input.userId) };
  }
  if (existing && input.issuedById === null) {
    return { outcome: "REVOKED_BEFORE", certificate: existing };
  }

  const [snapshot, course] = await Promise.all([
    buildSnapshot(tx, input),
    tx.course.findUniqueOrThrow({
      where: { id: input.courseId },
      select: { title: true, certificateValidityMonths: true, templateLinks: { select: { templateId: true }, take: 1 } }
    })
  ]);
  const folio = newFolio(input.now);
  const verificationCode = newVerificationCode();
  const until = enrollment?.accreditedAt
    ? enrollment.accreditedUntil
    : validUntil(input.now, course.certificateValidityMonths);
  const data = {
    templateId: course.templateLinks[0]?.templateId ?? null,
    status: "ISSUED" as const,
    folio,
    verificationCode,
    pdfStorageKey: "",
    issuedAt: input.now,
    cycle,
    scorePercent: snapshot.scorePercent,
    validUntil: until,
    snapshot,
    seal: certificateSeal({ folio, verificationCode, issuedAt: input.now, validUntil: until, snapshot }),
    issuedById: input.issuedById
  };
  const certificate = await tx.certificate.create({ data: { userId: input.userId, courseId: input.courseId, ...data } });

  // Los puntos se dan una sola vez por curso. Renovar o reemitir no los vuelve a dar, y
  // revocar no los quita.
  const sourceId = ledgerSourceId(input.userId, `CERT:${input.courseId}`);
  const alreadyScored = await tx.achievementEvent.findUnique({
    where: { sourceSystem_sourceId: { sourceSystem: LEDGER_SOURCE, sourceId } }
  });
  if (!alreadyScored) {
    await tx.achievementEvent.create({
      data: {
        userId: input.userId,
        title: `Constancia: ${course.title}`,
        points: XP_CERTIFICATE_ISSUED,
        pointsType: "certificate",
        occurredAt: input.now,
        sourceSystem: LEDGER_SOURCE,
        sourceId
      }
    });
  }

  return {
    outcome: "ISSUED",
    certificate,
    xpDelta: alreadyScored ? 0 : XP_CERTIFICATE_ISSUED,
    xpTotal: await totalXp(tx, input.userId)
  };
}
