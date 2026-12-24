/** Suspender, reactivar, cambiar roles y permisos o borrar una cuenta, sin dejar la plataforma sin quien la administre. */
import type { Permission, Role } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { AccessClosed } from "../contract.js";
import { closeAccess } from "./access-links.js";
import { syncPeople } from "./assignments.js";
import type { AuthContext } from "./auth.js";
import { takeTurn } from "./batches.js";
import { hasPassword } from "./credentials.js";
import { conflict } from "./http.js";
import { transaction, type Db } from "./notify.js";
import { assertRolesAllowed, changeableRoles, rolesOf, sortRoles, startingPermissions } from "./people.js";
import { defaultPermissions, effectivePermissions, grantablePermissions, mergePermissions } from "./permissions.js";
import { removeUnusedAssets } from "./uploads.js";

type Options = { auth: AuthContext; now: Date };

/**
 * La cuenta como está en este momento. Los cambios de estado, rol y permisos se hacen de uno en
 * uno: dos superadministradores que se quitan el acceso a la vez no dejan la plataforma sin ninguno.
 */
async function lockedAccount(tx: Db, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(734504)`;
  const account = await tx.user.findUniqueOrThrow({
    where: { id },
    select: {
      status: true,
      passwordHash: true,
      legacyPasswordHash: true,
      mustChangePassword: true,
      lastLoginAt: true,
      permissions: true,
      permissionsSetAt: true,
      roles: { select: { role: true } }
    }
  });
  return { ...account, roles: rolesOf(account) };
}

/**
 * Al darle más poder, lo que ya abría su cuenta deja de servir: sesiones, enlaces y contraseña
 * temporal. Quien la dio de alta pudo quedarse con alguno y entraría como ella. Solo vale el enlace
 * que sacó quien hace el cambio, y con la contraseña que la persona eligió vuelve a entrar. Regresa
 * si se quedó sin con qué entrar.
 */
async function closeForMorePower(tx: Db, id: string, account: Awaited<ReturnType<typeof lockedAccount>>, { auth, now }: Options): Promise<boolean> {
  const temporary = account.mustChangePassword && {
    passwordHash: null,
    legacyPasswordHash: null,
    legacyPasswordAlgo: null,
    mustChangePassword: false,
    // Quien nunca entró vuelve a esperar su enlace.
    ...(account.status === "ACTIVE" && !account.lastLoginAt ? { status: "INVITED" as const } : {})
  };
  await closeAccess(tx, id, now, auth.userId);
  await tx.user.update({ where: { id }, data: { ...temporary, tokenVersion: { increment: 1 } } });
  const locked = account.status === "INVITED" || (account.status === "ACTIVE" && account.mustChangePassword);
  return locked && (await tx.invitationToken.count({ where: { userId: id, usedAt: null, expiresAt: { gt: now } } })) === 0;
}

async function assertAnotherSuperadmin(tx: Db, id: string): Promise<void> {
  const others = await tx.user.count({
    where: { id: { not: id }, status: "ACTIVE", roles: { some: { role: "SUPERADMIN" } } }
  });
  if (others === 0) {
    throw conflict("Es el único superadministrador activo. Nombra a otro antes de quitarle el acceso.", "LAST_SUPERADMIN");
  }
}

/** Le cierra la puerta: sesiones, avisos al teléfono y enlaces. Falso si ya estaba suspendida. */
export function suspend(id: string, now: Date): Promise<boolean> {
  return transaction(async (tx) => {
    const account = await lockedAccount(tx, id);
    if (account.roles.includes("SUPERADMIN")) {
      await assertAnotherSuperadmin(tx, id);
    }
    const { count } = await tx.user.updateMany({
      where: { id, status: { not: "DISABLED" } },
      data: { status: "DISABLED", tokenVersion: { increment: 1 } }
    });
    await closeAccess(tx, id, now);
    return count > 0;
  });
}

/** Cierra su sesión y los avisos en todos sus aparatos. Con lo que regresa se le abre una nueva a quien lo pidió. */
export function closeSessions(id: string): Promise<{ id: string; tokenVersion: number }> {
  return transaction(async (tx) => {
    await closeAccess(tx, id, new Date());
    return tx.user.update({ where: { id }, data: { tokenVersion: { increment: 1 } }, select: { id: true, tokenVersion: true } });
  });
}

/** Le regresa el acceso y le asigna lo que le falte. Falso si ya estaba activa. */
export function reactivate(id: string, { auth, now }: Options): Promise<boolean> {
  return transaction(async (tx) => {
    await takeTurn(tx);
    const account = await lockedAccount(tx, id);
    if (account.status === "ACTIVE") {
      return false;
    }
    if (account.status === "INVITED") {
      throw conflict("Todavía no activa su cuenta. Mándale su enlace de acceso.", "INVITED");
    }
    // Quien nunca entró no tiene con qué entrar: vuelve a esperar su enlace.
    const status = hasPassword(account) || account.lastLoginAt ? "ACTIVE" : "INVITED";
    await tx.user.update({ where: { id }, data: { status } });
    await syncPeople(tx, { userIds: [id], actorId: auth.userId, now });
    return true;
  });
}

/** Deja exactamente esos roles. Regresa cuáles se agregaron, cuáles se quitaron y si necesita un enlace para entrar. */
export function setRoles(id: string, wanted: Role[], { auth, now }: Options): Promise<{ added: Role[]; removed: Role[] } & AccessClosed> {
  return transaction(async (tx) => {
    await takeTurn(tx);
    const account = await lockedAccount(tx, id);
    const { roles: current } = account;
    const roles = sortRoles(wanted);
    const added = roles.filter((role) => !current.includes(role));
    const removed = current.filter((role) => !roles.includes(role));
    if (added.length === 0 && removed.length === 0) {
      return { added, removed, needsLink: false };
    }
    assertRolesAllowed([...added, ...removed], changeableRoles(auth, { id, roles: current }));
    if (removed.includes("SUPERADMIN")) {
      await assertAnotherSuperadmin(tx, id);
    }
    await tx.userRole.deleteMany({ where: { userId: id, role: { in: removed } } });
    await tx.userRole.createMany({ data: added.map((role) => ({ userId: id, role })), skipDuplicates: true });
    const [top] = roles;
    if (top !== current[0] && (top === "STUDENT" || added.includes(top!))) {
      // Con un cargo nuevo empieza con los permisos de costumbre, no con los que le ajustaron en otro.
      await tx.user.update({ where: { id }, data: startingPermissions(auth, roles) });
    }
    const needsLink = added.some((role) => role !== "STUDENT") && (await closeForMorePower(tx, id, account, { auth, now }));
    await syncPeople(tx, { userIds: [id], actorId: auth.userId, now });
    return { added, removed, needsLink };
  });
}

/**
 * Guarda lo que puede hacer alguien del personal. Con null regresa a los permisos de costumbre
 * de su rol. Dice cuáles tenía, cuáles quedan y si necesita un enlace para entrar.
 */
export function setPermissions(
  id: string,
  requested: Permission[] | null,
  { auth, now }: Options
): Promise<{ before: Permission[]; after: Permission[] } & AccessClosed> {
  return transaction(async (tx) => {
    const account = await lockedAccount(tx, id);
    const usual = defaultPermissions(account.roles);
    const before = effectivePermissions(account);
    const after = mergePermissions({
      requested: requested ?? usual,
      current: before,
      grantable: grantablePermissions(auth, account.roles)
    });
    if (requested === null && after.join() === usual.join()) {
      await tx.user.update({ where: { id }, data: { permissions: [], permissionsSetAt: null, permissionsSetById: null } });
    } else if (after.join() !== before.join()) {
      // Guardar lo mismo no los vuelve ajustados a mano.
      await tx.user.update({ where: { id }, data: { permissions: after, permissionsSetAt: now, permissionsSetById: auth.userId } });
    }
    const more = after.some((permission) => !before.includes(permission));
    return { before, after, needsLink: more && (await closeForMorePower(tx, id, account, { auth, now })) };
  });
}

/**
 * Borra una cuenta que se dio de alta por error. Falso si ya entró o si hay algo hecho por ella
 * o a su nombre: esa historia no se puede perder.
 */
export async function deleteUnused(person: { id: string; photoAssetId: string | null }): Promise<boolean> {
  const none = { none: {} };
  const { count } = await getPrisma().user.deleteMany({
    where: {
      id: person.id,
      lastLoginAt: null,
      enrollments: {
        none: {
          OR: [
            { progressPercent: { gt: 0 } },
            { lastActivityAt: { not: null } },
            { trainedAt: { not: null } },
            { completedAt: { not: null } },
            { accreditedAt: { not: null } },
            { cycle: { gt: 1 } }
          ]
        }
      },
      achievementAwards: none,
      achievementEvents: none,
      assignedReinforcements: none,
      attendances: none,
      auditEvents: none,
      authoredAnnouncements: none,
      authoredCourses: none,
      certificates: none,
      clientReports: none,
      courseReviews: none,
      enrollmentCycles: none,
      externalCertificates: none,
      ledSessions: none,
      lessonProgress: none,
      managedServices: none,
      quizAttempts: none,
      reinforcements: none,
      resolvedReinforcements: none,
      signatories: none,
      surveyResponses: none,
      surveysReceived: none
    }
  });
  if (count > 0) {
    await removeUnusedAssets([person.photoAssetId]);
  }
  return count > 0;
}
