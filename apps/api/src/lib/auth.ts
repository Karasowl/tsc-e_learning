/**
 * Quién está pidiendo y qué puede hacer.
 *
 * Uso normal en una ruta:
 *   const auth = await authenticate(request);                    // cualquier sesión
 *   const auth = await authorizeStaff(request);                  // instructor o administración
 *   const auth = await authorize(request, "ASSIGNMENTS_MANAGE"); // con ese permiso
 *
 * Los tres lanzan un error 401 o 403 que se convierte en respuesta solo.
 */
import { getPrisma } from "@tsc-capacita/db";
import type { Permission, Role } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError, forbidden, unauthorized } from "./http.js";
import { effectivePermissions } from "./permissions.js";

export type AuthContext = {
  userId: string;
  displayName: string;
  roles: Role[];
  permissions: ReadonlySet<Permission>;
};

type SessionPayload = {
  sub?: string;
  /** Versión de los accesos de la cuenta cuando se entregó este (ver User.tokenVersion). */
  v?: number;
  /** Se abrió en un teléfono compartido. */
  shared?: boolean;
  iat?: number;
  exp?: number;
};

/** En un teléfono compartido la sesión dura un turno y no se renueva. */
const SHARED_SESSION = "12h";
const RENEW_AFTER_SECONDS = 24 * 60 * 60;

/** Mientras no cambie la contraseña temporal, la persona solo puede llegar aquí. */
const ALLOWED_BEFORE_PASSWORD_CHANGE = new Set(["/me", "/me/password", "/settings"]);

const resolved = new WeakMap<FastifyRequest, Promise<AuthContext>>();

/** Sesión válida, sin importar el rol. Lanza 401 si no la hay. */
export function authenticate(request: FastifyRequest): Promise<AuthContext> {
  let pending = resolved.get(request);
  if (!pending) {
    pending = resolveSession(request);
    resolved.set(request, pending);
  }
  return pending;
}

function readSession(request: FastifyRequest): (SessionPayload & { sub: string }) | null {
  const header = request.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return null;
  }
  try {
    const payload = request.server.jwt.verify<SessionPayload>(header.slice("Bearer ".length));
    return payload.sub ? { ...payload, sub: payload.sub } : null;
  } catch {
    return null;
  }
}

/** De quién dice ser la sesión, con la firma comprobada pero sin consultar la cuenta. */
export function sessionUserId(request: FastifyRequest): string | null {
  return readSession(request)?.sub ?? null;
}

async function resolveSession(request: FastifyRequest): Promise<AuthContext> {
  if (!request.headers.authorization) {
    throw unauthorized("Entra con tu cuenta para continuar.");
  }
  const payload = readSession(request);
  if (!payload) {
    throw unauthorized();
  }

  // Se consulta la cuenta en cada petición: quitar un rol, dar de baja a alguien o
  // cerrar sus sesiones tiene efecto en el momento, no cuando caduque el acceso.
  const user = await getPrisma().user.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      displayName: true,
      status: true,
      tokenVersion: true,
      mustChangePassword: true,
      permissions: true,
      permissionsSetAt: true,
      roles: { select: { role: true } }
    }
  });

  if (!user || user.status !== "ACTIVE" || (payload.v ?? 0) !== user.tokenVersion) {
    throw unauthorized();
  }

  if (user.mustChangePassword && !ALLOWED_BEFORE_PASSWORD_CHANGE.has(request.routeOptions.url ?? "")) {
    throw new HttpError(403, "Antes de seguir, elige tu propia contraseña.", { code: "PASSWORD_CHANGE_REQUIRED" });
  }

  const roles = user.roles.map((entry) => entry.role);
  return {
    userId: user.id,
    displayName: user.displayName,
    roles,
    permissions: new Set(effectivePermissions({ roles, permissions: user.permissions, permissionsSetAt: user.permissionsSetAt }))
  };
}

/** Personal de TSC: instructor, administrador o superadministrador. */
export async function authorizeStaff(request: FastifyRequest): Promise<AuthContext> {
  const auth = await authenticate(request);
  if (!isStaff(auth)) {
    throw forbidden();
  }
  return auth;
}

/** Con cualquiera de los permisos indicados. */
export async function authorize(request: FastifyRequest, ...anyOf: Permission[]): Promise<AuthContext> {
  const auth = await authorizeStaff(request);
  if (!anyOf.some((permission) => auth.permissions.has(permission))) {
    throw forbidden("Tu cuenta no tiene permiso para esto. Pídelo a quien administra la plataforma.");
  }
  return auth;
}

/** Administrador o superadministrador, con el permiso indicado si se pasa uno. */
export async function authorizeAdmin(request: FastifyRequest, permission?: Permission): Promise<AuthContext> {
  const auth = permission ? await authorize(request, permission) : await authorizeStaff(request);
  if (!isAdmin(auth)) {
    throw forbidden("Esto solo lo puede hacer la administración.");
  }
  return auth;
}

export async function authorizeSuperAdmin(request: FastifyRequest): Promise<AuthContext> {
  const auth = await authenticate(request);
  if (!isSuperAdmin(auth)) {
    throw forbidden("Esto solo lo puede hacer el superadministrador.");
  }
  return auth;
}

type RoleHolder = { roles: Role[] };

export function hasAnyRole(auth: RoleHolder, roles: Role[]) {
  return roles.some((role) => auth.roles.includes(role));
}

/** Administración: su alcance es toda la plataforma. */
export function isAdmin(auth: RoleHolder) {
  return hasAnyRole(auth, ["ADMIN", "SUPERADMIN"]);
}

export function isSuperAdmin(auth: RoleHolder) {
  return auth.roles.includes("SUPERADMIN");
}

export function isStaff(auth: RoleHolder) {
  return hasAnyRole(auth, ["TEACHER", "ADMIN", "SUPERADMIN"]);
}

export function can(auth: { permissions: ReadonlySet<Permission> }, permission: Permission) {
  return auth.permissions.has(permission);
}

/** Acceso firmado que la web guarda y manda en cada petición. */
export function signSession(
  server: FastifyInstance,
  user: { id: string; tokenVersion: number },
  options: { shared?: boolean } = {}
): string {
  const payload = { sub: user.id, v: user.tokenVersion };
  return options.shared
    ? server.jwt.sign({ ...payload, shared: true }, { expiresIn: SHARED_SESSION })
    : server.jwt.sign(payload);
}

/**
 * Otra sesión del mismo tipo que la que trae, para después de cerrar las anteriores. En un teléfono
 * compartido termina a la misma hora: si no, bastaría pedirla de nuevo para no salir nunca.
 */
export function replaceSession(request: FastifyRequest, user: { id: string; tokenVersion: number }): string {
  const { shared, exp } = readSession(request) ?? {};
  return shared && exp
    ? request.server.jwt.sign({ sub: user.id, v: user.tokenVersion, shared: true }, { expiresIn: Math.max(1, exp - Math.floor(Date.now() / 1000)) })
    : signSession(request.server, user);
}

/**
 * Sesión con la fecha al día para quien sigue usando la app, o null si todavía no hace
 * falta. Así nadie pierde su acceso a media capacitación por no haber salido y entrado.
 */
export function renewedSession(request: FastifyRequest): string | null {
  const session = readSession(request);
  if (!session || session.shared || Date.now() / 1000 - (session.iat ?? 0) < RENEW_AFTER_SECONDS) {
    return null;
  }
  return signSession(request.server, { id: session.sub, tokenVersion: session.v ?? 0 });
}
