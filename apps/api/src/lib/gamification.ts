/**
 * Motor de gamificacion ("carrera del guardia").
 *
 * XP real y persistido: el XP total de un usuario es la suma de sus
 * `AchievementEvent.points` (incluye el historial GamiPress importado con
 * sourceSystem "seed" y los eventos nuevos que este motor otorga con
 * sourceSystem "ledger"). Cada evento nuevo lleva una clave idempotente
 * (p.ej. "LESSON:<lessonId>", "CERT:<courseId>") para no doble-otorgar.
 *
 * La idempotencia se apoya en la restriccion unica ya existente del esquema
 * `@@unique([sourceSystem, sourceId])` de AchievementEvent / AchievementAward.
 * Como esa clave es global (no por usuario), el `sourceId` se namespacea con el
 * userId: `${userId}:${key}`. Asi dos usuarios pueden completar la misma leccion
 * sin colisionar, y el mismo usuario no cobra dos veces el mismo evento.
 */
import type { CourseKind, Prisma } from "@prisma/client";
import type { RankInfo } from "../contract.js";

/** Marca de origen para las filas creadas por este motor (vs. "seed" de GamiPress). */
export const LEDGER_SOURCE = "ledger";

/** Puntos de XP por evento real. */
export const XP_LESSON_COMPLETED = 10;
export const XP_CERTIFICATE_ISSUED = 240;

// ---------------------------------------------------------------------------
// Rangos (funcion pura)
// ---------------------------------------------------------------------------
export type Rank = { level: number; name: string; floor: number };

/**
 * Umbrales y nombres de la carrera. `level` es 1-based (Aspirante = nivel 1)
 * para que el front pueda mostrar "Nivel N" de forma natural y para que
 * `after.level > before.level` detecte un ascenso.
 */
export const RANKS: Rank[] = [
  { level: 1, name: "Aspirante", floor: 0 },
  { level: 2, name: "Guardia", floor: 400 },
  { level: 3, name: "Guardia 1ª", floor: 1000 },
  { level: 4, name: "Supervisor", floor: 1500 },
  { level: 5, name: "Jefe de Turno", floor: 2400 },
  { level: 6, name: "Comandante", floor: 3600 }
];

/**
 * Deriva el rango a partir del XP total. Funcion pura y total: cualquier XP
 * (incluido negativo, NaN o fraccion) cae en un rango valido.
 */
export function rankInfo(xp: number): RankInfo {
  const safeXp = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;

  let index = 0;
  for (let i = 0; i < RANKS.length; i += 1) {
    if (safeXp >= RANKS[i]!.floor) {
      index = i;
    }
  }

  const current = RANKS[index]!;
  const nextRank = RANKS[index + 1] ?? null;
  const next = nextRank ? nextRank.floor : null;
  const toNext = next === null ? null : Math.max(0, next - safeXp);

  const percent = next === null ? 100 : Math.round(((safeXp - current.floor) / (next - current.floor)) * 10_000) / 100;

  return { level: current.level, name: current.name, xp: safeXp, next, toNext, percent, nextName: nextRank?.name ?? null };
}

/**
 * Detecta si pasar de `xpBefore` a `xpAfter` produjo un ascenso de rango.
 * Funcion pura y total sobre `rankInfo` (reutiliza los mismos umbrales, no los
 * redefine): hay ascenso cuando el nivel del rango resultante es mayor que el
 * inicial. `rankName` es el nombre del rango tras el cambio.
 */
export function detectAscension(
  xpBefore: number,
  xpAfter: number
): { ascended: boolean; rankName: string } {
  const rankBefore = rankInfo(xpBefore);
  const rankAfter = rankInfo(xpAfter);
  return {
    ascended: rankAfter.level > rankBefore.level,
    rankName: rankAfter.name
  };
}

// ---------------------------------------------------------------------------
// Ledger de XP (idempotente)
// ---------------------------------------------------------------------------
/** `sourceId` idempotente por usuario para un evento del ledger. */
export function ledgerSourceId(userId: string, key: string): string {
  return `${userId}:${key}`;
}

/** Suma pura de puntos de una lista de eventos (usado en tests y calculos). */
export function sumPoints(events: Array<{ points: number }>): number {
  return events.reduce((total, event) => total + event.points, 0);
}

export type GrantXpResult = {
  /** true si este llamado inserto un evento nuevo (XP realmente otorgado ahora). */
  created: boolean;
  /** Puntos sumados en este llamado (0 si el evento ya existia). */
  xpDelta: number;
  /** XP total del usuario despues de este llamado. */
  xpTotal: number;
};

/**
 * XP total de un usuario = suma de TODOS sus AchievementEvent.points
 * (historial GamiPress + eventos del ledger).
 */
export async function totalXp(
  prisma: Prisma.TransactionClient,
  userId: string
): Promise<number> {
  const aggregate = await prisma.achievementEvent.aggregate({
    where: { userId },
    _sum: { points: true }
  });
  return aggregate._sum.points ?? 0;
}

/**
 * Otorga XP por un evento real, una sola vez por persona y clave. Si dos peticiones
 * llegan juntas, la base deja pasar solo a una. No lanza por duplicado, porque dentro
 * de una transaccion un choque la echaria a perder completa.
 */
export async function grantXp(
  prisma: Prisma.TransactionClient,
  opts: {
    userId: string;
    key: string;
    points: number;
    title: string;
    pointsType?: string;
    occurredAt?: Date;
  }
): Promise<GrantXpResult> {
  const sourceId = ledgerSourceId(opts.userId, opts.key);
  const { count } = await prisma.achievementEvent.createMany({
    data: [
      {
        userId: opts.userId,
        title: opts.title,
        points: opts.points,
        pointsType: opts.pointsType ?? "ledger",
        occurredAt: opts.occurredAt ?? new Date(),
        sourceSystem: LEDGER_SOURCE,
        sourceId
      }
    ],
    skipDuplicates: true
  });

  return {
    created: count === 1,
    xpDelta: count === 1 ? opts.points : 0,
    xpTotal: await totalXp(prisma, opts.userId)
  };
}

// ---------------------------------------------------------------------------
// Insignias
// ---------------------------------------------------------------------------

/** Las que existen. Al encender la API se crean o se actualizan en la base (lib/startup.ts). */
export const BADGES = [
  { slug: "examinador-aprobado", title: "Primer examen", description: "Aprobaste tu primer examen.", points: 100 },
  { slug: "a-la-primera", title: "A la primera", description: "Aprobaste un examen en tu primer intento.", points: 150 },
  { slug: "examen-perfecto", title: "Examen perfecto", description: "Contestaste bien todas las preguntas de un examen.", points: 150 },
  { slug: "primer-diploma", title: "Primera constancia", description: "Acreditaste tu primer curso.", points: 200 },
  { slug: "consignas", title: "Conoce su servicio", description: "Acreditaste las consignas de un servicio.", points: 200 },
  { slug: "racha-7", title: "Siete días seguidos", description: "Estudiaste siete días seguidos.", points: 200 },
  { slug: "tres-cursos", title: "Tres cursos", description: "Acreditaste tres cursos.", points: 300 },
  { slug: "diez-cursos", title: "Diez cursos", description: "Acreditaste diez cursos.", points: 1000 }
] as const;

export type BadgeSlug = (typeof BADGES)[number]["slug"];

/**
 * Da una insignia si la persona no la tiene. No suman puntos: los puntos salen solo de
 * clases y constancias, para que el total se pueda explicar.
 */
export async function awardBadge(
  tx: Prisma.TransactionClient,
  input: { userId: string; slug: BadgeSlug; courseId?: string | null; now: Date }
): Promise<boolean> {
  const badge = await tx.achievement.findUnique({ where: { slug: input.slug }, select: { id: true, points: true } });
  if (!badge) {
    return false;
  }
  const already = await tx.achievementAward.findFirst({
    where: { userId: input.userId, achievementId: badge.id },
    select: { id: true }
  });
  if (already) {
    return false;
  }
  const { count } = await tx.achievementAward.createMany({
    data: [
      {
        sourceSystem: LEDGER_SOURCE,
        sourceId: ledgerSourceId(input.userId, `ACH:${input.slug}`),
        userId: input.userId,
        achievementId: badge.id,
        courseId: input.courseId ?? null,
        points: badge.points,
        awardedAt: input.now
      }
    ],
    skipDuplicates: true
  });
  return count === 1;
}

async function awardAll(
  tx: Prisma.TransactionClient,
  input: { userId: string; courseId?: string | null; now: Date },
  rules: Array<[BadgeSlug, boolean]>
): Promise<BadgeSlug[]> {
  const won: BadgeSlug[] = [];
  for (const [slug, deserved] of rules) {
    if (deserved && (await awardBadge(tx, { ...input, slug }))) {
      won.push(slug);
    }
  }
  return won;
}

/** Al acreditar un curso. `accredited`: cuántos lleva, contando este. */
export function awardCourseBadges(
  tx: Prisma.TransactionClient,
  input: { userId: string; courseId: string; kind: CourseKind; accredited: number; now: Date }
): Promise<BadgeSlug[]> {
  return awardAll(tx, input, [
    ["primer-diploma", true],
    ["consignas", input.kind === "SITE_ORDERS"],
    ["tres-cursos", input.accredited >= 3],
    ["diez-cursos", input.accredited >= 10]
  ]);
}

/** Al aprobar un examen. */
export function awardExamBadges(
  tx: Prisma.TransactionClient,
  input: { userId: string; courseId: string; scorePercent: number; firstTry: boolean; now: Date }
): Promise<BadgeSlug[]> {
  return awardAll(tx, input, [
    ["examinador-aprobado", true],
    ["a-la-primera", input.firstTry],
    ["examen-perfecto", input.scorePercent >= 100]
  ]);
}

/** Al estudiar otro día seguido. */
export function awardStreakBadges(
  tx: Prisma.TransactionClient,
  input: { userId: string; streak: number; now: Date }
): Promise<BadgeSlug[]> {
  return awardAll(tx, input, [["racha-7", input.streak >= 7]]);
}
