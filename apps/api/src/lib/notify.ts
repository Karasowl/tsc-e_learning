/**
 * Avisos dentro de la app y al teléfono. Aquí solo se guardan: los manda al teléfono
 * el trabajo en segundo plano (lib/jobs), que respeta las horas de descanso.
 */
import { setTimeout as sleep } from "node:timers/promises";
import type { Permission, Prisma, Role } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { effectivePermissions } from "./permissions.js";
import { getSettings } from "./settings.js";
import { nextPushTime } from "./time.js";

/** Conexión normal o la de una transacción abierta. */
export type Db = Prisma.TransactionClient;

export const NOTICE_KINDS = [
  "ENROLLMENT",
  "DEADLINE",
  "EXAM",
  "REINFORCEMENT",
  "CERTIFICATE",
  "SESSION",
  "ANNOUNCEMENT",
  "SYSTEM"
] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

export type NoticePrefs = {
  /** Avisos que esta persona no quiere en el teléfono. En la app los sigue viendo. */
  mutedKinds: NoticeKind[];
  email: boolean;
};

export function readNoticePrefs(value: unknown): NoticePrefs {
  const record = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const muted = Array.isArray(record.mutedKinds) ? record.mutedKinds : [];
  return {
    mutedKinds: NOTICE_KINDS.filter((kind) => muted.includes(kind)),
    email: record.email !== false
  };
}

/** El aviso trae solo el principio. Ahí se lee completo. */
export const announcementHref = (id: string) => `/avisos?anuncio=${encodeURIComponent(id)}`;

export type NoticeInput = {
  userIds: string[];
  kind: NoticeKind;
  title: string;
  body?: string | null;
  /** Pantalla que abre, por ejemplo /cursos/abc. */
  href?: string | null;
  /** De qué sale el aviso, para poder corregirlo o quitarlo después. */
  link?: { type: string; id: string };
  /** También al teléfono, si la persona lo aceptó. */
  push?: boolean;
  now?: Date;
};

/** Deja un aviso en la bandeja de cada persona. Devuelve a cuántas les llegó. */
export async function notify(client: Db, input: NoticeInput): Promise<number> {
  const userIds = [...new Set(input.userIds)];
  if (userIds.length === 0) {
    return 0;
  }
  const now = input.now ?? new Date();

  let pushAt: Date | null = null;
  let muted = new Set<string>();
  if (input.push) {
    const [settings, users] = await Promise.all([
      getSettings(),
      client.user.findMany({ where: { id: { in: userIds } }, select: { id: true, notificationPrefs: true } })
    ]);
    pushAt = nextPushTime(now, settings.quietHours);
    muted = new Set(
      users.filter((user) => readNoticePrefs(user.notificationPrefs).mutedKinds.includes(input.kind)).map((user) => user.id)
    );
  }

  const result = await client.notification.createMany({
    data: userIds.map((userId) => ({
      userId,
      kind: input.kind,
      title: input.title,
      body: input.body ?? null,
      href: input.href ?? null,
      linkType: input.link?.type ?? null,
      linkId: input.link?.id ?? null,
      pushAt: muted.has(userId) ? null : pushAt,
      createdAt: now
    }))
  });
  return result.count;
}

const STAFF_ROLES: Role[] = ["SUPERADMIN", "ADMIN", "TEACHER"];

/**
 * A quién del personal le toca enterarse de algo que le pasó a una persona o a un
 * curso: quien imparte el curso, los responsables del servicio donde trabaja y la
 * administración, siempre que tengan el permiso indicado.
 */
export async function staffToNotify(
  client: Db,
  about: { courseId?: string | null; personId?: string | null; serviceId?: string | null; permission: Permission }
): Promise<string[]> {
  const [staff, course, managers] = await Promise.all([
    client.user.findMany({
      where: { status: "ACTIVE", roles: { some: { role: { in: STAFF_ROLES } } } },
      select: { id: true, permissions: true, permissionsSetAt: true, roles: { select: { role: true } } }
    }),
    about.courseId ? client.course.findUnique({ where: { id: about.courseId }, select: { teacherId: true } }) : null,
    about.personId || about.serviceId
      ? client.serviceManager.findMany({
          where: {
            OR: [
              ...(about.serviceId ? [{ serviceId: about.serviceId }] : []),
              ...(about.personId
                ? [{ service: { assignments: { some: { userId: about.personId, endedAt: null } } } }]
                : [])
            ]
          },
          select: { userId: true }
        })
      : []
  ]);

  const close = new Set(managers.map((manager) => manager.userId));
  if (course?.teacherId) {
    close.add(course.teacherId);
  }

  return staff
    .filter((user) => {
      const roles = user.roles.map((entry) => entry.role);
      const admin = roles.includes("ADMIN") || roles.includes("SUPERADMIN");
      if (!admin && !close.has(user.id)) {
        return false;
      }
      return effectivePermissions({ roles, permissions: user.permissions, permissionsSetAt: user.permissionsSetAt }).includes(
        about.permission
      );
    })
    .map((user) => user.id);
}

const CLASH_ATTEMPTS = 4;

/** Dos operaciones esperaban cada una lo que tenía la otra, y la base deshizo una completa. */
function isClash(error: unknown): boolean {
  const { code, meta, message } = (error ?? {}) as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
  return code === "P2034" || meta?.code === "40P01" || (typeof message === "string" && message.includes("40P01"));
}

/**
 * Junta varias escrituras para que se guarden todas o ninguna. Si choca con otra operación se
 * repite desde el principio, así que `work` no debe cambiar nada que esté fuera de la base.
 */
export async function transaction<T>(work: (tx: Db) => Promise<T>): Promise<T> {
  // Los avisos usan los ajustes. Leerlos adentro pediría otra conexión, y con muchas peticiones
  // a la vez se quedarían esperándose unas a otras hasta fallar.
  await getSettings();
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await getPrisma().$transaction(work, { maxWait: 10_000, timeout: 30_000 });
    } catch (error) {
      if (attempt === CLASH_ATTEMPTS || !isClash(error)) {
        throw error;
      }
      // Un rato distinto cada quien, para que no vuelvan a chocar.
      await sleep(Math.random() * 80 * attempt);
    }
  }
}
