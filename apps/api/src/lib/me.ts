/** Lo que la web necesita saber de quien entró, y cómo se le abre la sesión. */
import type { FastifyInstance } from "fastify";
import { getPrisma } from "@tsc-capacita/db";
import type { Me, Session } from "../contract.js";
import { assetLinkSelect, optionalAssetUrl } from "./asset-urls.js";
import { signSession } from "./auth.js";
import { hasPassword } from "./credentials.js";
import { rolesOf } from "./people.js";
import { effectivePermissions } from "./permissions.js";
import { activeServicesSelect, currentService, personRef, personSelect } from "./views.js";

export async function buildMe(userId: string): Promise<Me> {
  const user = await getPrisma().user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      ...personSelect,
      ...activeServicesSelect,
      email: true,
      phone: true,
      employeeCode: true,
      bio: true,
      mustChangePassword: true,
      passwordHash: true,
      legacyPasswordHash: true,
      permissions: true,
      permissionsSetAt: true,
      roles: { select: { role: true } },
      signatureAsset: { select: assetLinkSelect },
      _count: {
        select: {
          notifications: { where: { readAt: null } },
          enrollments: { where: { status: { not: "SUSPENDED" } } }
        }
      }
    }
  });
  const roles = rolesOf(user);
  return {
    ...personRef(user),
    email: user.email,
    phone: user.phone,
    employeeCode: user.employeeCode,
    bio: user.bio,
    signatureUrl: optionalAssetUrl(user.signatureAsset),
    roles,
    permissions: effectivePermissions({ roles, permissions: user.permissions, permissionsSetAt: user.permissionsSetAt }),
    home: roles[0] ?? "STUDENT",
    learns: roles.includes("STUDENT") || user._count.enrollments > 0,
    service: currentService(user),
    mustChangePassword: user.mustChangePassword,
    hasPassword: hasPassword(user),
    unreadNotices: user._count.notifications
  };
}

export async function openSession(
  server: FastifyInstance,
  account: { id: string; tokenVersion: number },
  options: { shared?: boolean } = {}
): Promise<Session> {
  await getPrisma().user.update({ where: { id: account.id }, data: { lastLoginAt: new Date() } });
  return { token: signSession(server, account, options), user: await buildMe(account.id) };
}
