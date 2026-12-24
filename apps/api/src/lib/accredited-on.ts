/**
 * Si una persona tenía acreditado un curso en cierta fecha, aunque desde entonces lo haya
 * renovado, se le haya vencido o le hayan revocado la constancia. Lo de hoy se responde
 * con lib/training-status.ts. Esto es para contar un periodo que ya pasó.
 */
import type { CertificateStatus, EnrollmentStatus, Prisma } from "@prisma/client";
import { validUntil } from "./issue-certificate.js";
import { numberOrNull } from "./views.js";

type Score = Prisma.Decimal | number | null;

export type TrainingHistory = {
  enrollment:
    | {
        status: EnrollmentStatus;
        cycle: number;
        enrolledAt: Date;
        completedAt: Date | null;
        accreditedAt: Date | null;
        accreditedUntil: Date | null;
        scorePercent: Score;
      }
    | undefined;
  /** Vueltas anteriores, ya cerradas. */
  cycles: Array<{ cycle: number; completedAt: Date | null; scorePercent: Score }>;
  certificates: Array<{ cycle: number; status: CertificateStatus; validUntil: Date | null }>;
  /** Meses que vale el curso. Vacío: no caduca. */
  validityMonths: number | null;
};

export type Accreditation = { at: Date; scorePercent: number | null; revoked: boolean };

/**
 * La vuelta con la que estaba acreditada en ese momento, o null si no lo estaba.
 *
 * `revoked` quiere decir que la acreditó y después le quitaron la constancia sin emitirle
 * otra. No importa cuándo: quien compruebe hoy ese folio verá que ya no vale.
 */
export function accreditedOn(history: TrainingHistory, moment: Date): Accreditation | null {
  const { enrollment, cycles, certificates, validityMonths } = history;
  const rounds: Array<{ cycle: number | null; at: Date; until: Date | null; scorePercent: Score }> = [];

  // La vuelta de ahora, si ya la terminó. Una pausa de después no se lo quita.
  const finished =
    enrollment?.completedAt ?? (enrollment?.status === "COMPLETED" ? (enrollment.accreditedAt ?? enrollment.enrolledAt) : null);
  if (enrollment && finished) {
    rounds.push({ cycle: enrollment.cycle, at: finished, until: enrollment.accreditedUntil, scorePercent: enrollment.scorePercent });
  }
  // Si no, lo que conserva de una vuelta anterior.
  const kept =
    enrollment?.accreditedAt && !finished
      ? { at: enrollment.accreditedAt, until: enrollment.accreditedUntil, scorePercent: enrollment.scorePercent }
      : null;
  for (const { cycle, completedAt, scorePercent } of cycles) {
    if (completedAt) {
      // La asignación guarda hasta cuándo vale la última acreditación. De las anteriores lo
      // dice su constancia y, si no la hubo, se calcula con lo que vale el curso.
      const paper = certificates.find((item) => item.cycle === cycle);
      const until =
        completedAt.getTime() === kept?.at.getTime()
          ? kept.until
          : paper
            ? paper.validUntil
            : validUntil(completedAt, validityMonths);
      rounds.push({ cycle, at: completedAt, until, scorePercent });
    }
  }
  if (kept && !rounds.some((round) => round.at.getTime() === kept.at.getTime())) {
    // Acreditaciones de antes de guardar cada vuelta.
    rounds.push({ cycle: null, ...kept });
  }

  const valid = rounds
    .filter((round) => round.at <= moment && (round.until === null || round.until >= moment))
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .map((round): Accreditation => {
      const papers = certificates.filter((item) => item.cycle === round.cycle);
      return {
        at: round.at,
        scorePercent: numberOrNull(round.scorePercent),
        revoked: papers.length > 0 && papers.every((item) => item.status === "REVOKED")
      };
    });
  return valid.find((item) => !item.revoked) ?? valid[0] ?? null;
}
