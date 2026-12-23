/**
 * Permisos de la plataforma. Son 14 (el tope acordado es 15) y no cambian de nombre
 * según la pantalla: el catálogo de aquí es el que se muestra al administrarlos.
 *
 * Cómo se decide lo que puede hacer una persona:
 *  1. El superadministrador puede todo, siempre.
 *  2. Un administrador o un instructor arranca con los permisos de costumbre de su rol.
 *  3. Si alguien con más alcance se los ajustó, manda esa lista.
 *  4. Los permisos dicen qué se puede hacer. Sobre qué cursos o personas, lo dice
 *     lib/scope.ts: el instructor solo ve lo suyo, el administrador ve todo.
 */
import type { Permission, Role } from "@prisma/client";

export type PermissionInfo = {
  key: Permission;
  group: string;
  label: string;
  description: string;
  /** Roles a los que se les puede dar. */
  roles: Role[];
  /** Roles que lo traen de costumbre. */
  defaults: Role[];
};

export const PERMISSION_CATALOG: PermissionInfo[] = [
  {
    key: "COURSES_CREATE",
    group: "Cursos",
    label: "Crear cursos y exámenes",
    description: "Armar cursos propios con sus clases, material, exámenes y consignas.",
    roles: ["ADMIN", "TEACHER"],
    defaults: ["ADMIN", "TEACHER"]
  },
  {
    key: "COURSES_PUBLISH",
    group: "Cursos",
    label: "Publicar cursos",
    description: "Poner un curso a disposición de los colaboradores. Sin este permiso, el curso se manda a revisión.",
    roles: ["ADMIN", "TEACHER"],
    defaults: ["ADMIN", "TEACHER"]
  },
  {
    key: "COURSES_ALL",
    group: "Cursos",
    label: "Editar los cursos de todos",
    description: "Corregir, publicar o archivar cursos que hizo otra persona y ver sus resultados.",
    roles: ["ADMIN", "TEACHER"],
    defaults: ["ADMIN"]
  },
  {
    key: "ASSIGNMENTS_MANAGE",
    group: "Capacitación",
    label: "Asignar cursos",
    description: "Asignar cursos a personas o servicios, cambiar plazos y pedir que se renueven.",
    roles: ["ADMIN", "TEACHER"],
    defaults: ["ADMIN", "TEACHER"]
  },
  {
    key: "TRAINING_RELEASE",
    group: "Capacitación",
    label: "Reforzar y liberar exámenes",
    description: "Registrar capacitación en sitio, anotar el refuerzo de quien reprobó y abrirle otro intento.",
    roles: ["ADMIN", "TEACHER"],
    defaults: ["ADMIN", "TEACHER"]
  },
  {
    key: "PEOPLE_VIEW",
    group: "Personas",
    label: "Ver expedientes",
    description: "Consultar el avance, las calificaciones y las constancias de los colaboradores.",
    roles: ["ADMIN", "TEACHER"],
    defaults: ["ADMIN", "TEACHER"]
  },
  {
    key: "PEOPLE_MANAGE",
    group: "Personas",
    label: "Dar de alta y editar colaboradores",
    description: "Crear cuentas, corregir datos, enviar accesos y dar de baja.",
    roles: ["ADMIN", "TEACHER"],
    defaults: ["ADMIN"]
  },
  {
    key: "INSTRUCTORS_MANAGE",
    group: "Personas",
    label: "Administrar instructores",
    description: "Nombrar instructores, decidir sus permisos y ver cómo los evalúan los colaboradores.",
    roles: ["ADMIN"],
    defaults: ["ADMIN"]
  },
  {
    key: "CERTIFICATES_ISSUE",
    group: "Constancias",
    label: "Emitir y revocar constancias",
    description: "Emitir, revocar, imprimir por lote y registrar la entrega de constancias.",
    roles: ["ADMIN", "TEACHER"],
    defaults: ["ADMIN"]
  },
  {
    key: "CERTIFICATES_DESIGN",
    group: "Constancias",
    label: "Diseñar constancias",
    description: "Cambiar el texto y el fondo de las constancias y decidir quién las firma.",
    roles: ["ADMIN"],
    defaults: ["ADMIN"]
  },
  {
    key: "CLIENTS_MANAGE",
    group: "Clientes",
    label: "Administrar clientes y servicios",
    description: "Dar de alta clientes, servicios, puestos, responsables y los cursos que exige cada servicio.",
    roles: ["ADMIN"],
    defaults: ["ADMIN"]
  },
  {
    key: "CLIENT_REPORTS",
    group: "Clientes",
    label: "Preparar reportes para clientes",
    description: "Elegir qué se le cuenta al cliente y descargar el reporte.",
    roles: ["ADMIN", "TEACHER"],
    defaults: ["ADMIN"]
  },
  {
    key: "ANNOUNCEMENTS_PUBLISH",
    group: "Comunicación",
    label: "Publicar avisos",
    description: "Mandar avisos a los colaboradores. Un administrador también configura los correos automáticos.",
    roles: ["ADMIN", "TEACHER"],
    defaults: ["ADMIN", "TEACHER"]
  },
  {
    key: "AUDIT_VIEW",
    group: "Comunicación",
    label: "Consultar la bitácora",
    description: "Ver quién hizo cada cambio importante y cuándo.",
    roles: ["ADMIN"],
    defaults: ["ADMIN"]
  }
];

export const ALL_PERMISSIONS: Permission[] = PERMISSION_CATALOG.map((item) => item.key);

export type PermissionPreset = {
  key: string;
  label: string;
  description: string;
  role: "ADMIN" | "TEACHER";
  permissions: Permission[];
};

/** Puntos de partida para no marcar casilla por casilla. */
export const PERMISSION_PRESETS: PermissionPreset[] = [
  {
    key: "admin-completo",
    label: "Administración completa",
    description: "Todo lo que puede hacer un administrador.",
    role: "ADMIN",
    permissions: defaultPermissions(["ADMIN"])
  },
  {
    key: "operaciones",
    label: "Operaciones",
    description: "Servicios, asignaciones, refuerzos y avisos. No toca cuentas de instructores ni diseño de constancias.",
    role: "ADMIN",
    permissions: [
      "ASSIGNMENTS_MANAGE",
      "TRAINING_RELEASE",
      "PEOPLE_VIEW",
      "CLIENTS_MANAGE",
      "CLIENT_REPORTS",
      "ANNOUNCEMENTS_PUBLISH"
    ]
  },
  {
    key: "capital-humano",
    label: "Capital humano",
    description: "Altas, expedientes, constancias y asignaciones.",
    role: "ADMIN",
    permissions: [
      "ASSIGNMENTS_MANAGE",
      "PEOPLE_VIEW",
      "PEOPLE_MANAGE",
      "CERTIFICATES_ISSUE",
      "CLIENT_REPORTS",
      "ANNOUNCEMENTS_PUBLISH"
    ]
  },
  {
    key: "solo-consulta",
    label: "Solo consulta",
    description: "Ve expedientes, la bitácora y los reportes, sin cambiar nada.",
    role: "ADMIN",
    permissions: ["PEOPLE_VIEW", "CLIENT_REPORTS", "AUDIT_VIEW"]
  },
  {
    key: "instructor-completo",
    label: "Instructor",
    description: "Crea y publica sus cursos, los asigna, refuerza y libera exámenes.",
    role: "TEACHER",
    permissions: defaultPermissions(["TEACHER"])
  },
  {
    key: "supervisor",
    label: "Supervisor de servicio",
    description: "Capacita en sitio, refuerza y libera a la gente de sus servicios. No crea cursos.",
    role: "TEACHER",
    permissions: ["ASSIGNMENTS_MANAGE", "TRAINING_RELEASE", "PEOPLE_VIEW", "ANNOUNCEMENTS_PUBLISH"]
  },
  {
    key: "instructor-revision",
    label: "Instructor con revisión",
    description: "Arma cursos, pero alguien más los revisa antes de publicarse.",
    role: "TEACHER",
    permissions: ["COURSES_CREATE", "TRAINING_RELEASE", "PEOPLE_VIEW"]
  }
];

/** Permisos que trae de costumbre una persona con esos roles. */
export function defaultPermissions(roles: Role[]): Permission[] {
  if (roles.includes("SUPERADMIN")) {
    return [...ALL_PERMISSIONS];
  }
  return PERMISSION_CATALOG.filter((item) => item.defaults.some((role) => roles.includes(role))).map((item) => item.key);
}

/** Permisos que se le pueden llegar a dar a una persona con esos roles. */
export function assignablePermissions(roles: Role[]): Permission[] {
  if (roles.includes("SUPERADMIN")) {
    return [...ALL_PERMISSIONS];
  }
  return PERMISSION_CATALOG.filter((item) => item.roles.some((role) => roles.includes(role))).map((item) => item.key);
}

export type PermissionHolder = {
  roles: Role[];
  permissions: Permission[];
  permissionsSetAt: Date | null;
};

/**
 * Permisos que valen hoy. Una lista ajustada se recorta a lo que admite el rol: si a
 * un administrador lo pasan a instructor, lo exclusivo de administración se cae solo.
 */
export function effectivePermissions(holder: PermissionHolder): Permission[] {
  if (holder.roles.includes("SUPERADMIN")) {
    return [...ALL_PERMISSIONS];
  }
  if (!holder.permissionsSetAt) {
    return defaultPermissions(holder.roles);
  }
  const allowed = new Set(assignablePermissions(holder.roles));
  return ALL_PERMISSIONS.filter((key) => allowed.has(key) && holder.permissions.includes(key));
}

export type Actor = { userId: string; roles: Role[]; permissions: ReadonlySet<Permission> };
export type Target = { id: string; roles: Role[] };

/**
 * Quién puede tocar la cuenta de quién. Un administrador no toca a otro
 * administrador ni al superadministrador. Nadie se administra a sí mismo por aquí:
 * para eso está su propio perfil.
 */
export function canManageAccount(actor: Actor, target: Target): boolean {
  if (actor.userId === target.id) {
    return false;
  }
  if (actor.roles.includes("SUPERADMIN")) {
    return true;
  }
  if (target.roles.includes("SUPERADMIN") || target.roles.includes("ADMIN")) {
    return false;
  }
  if (target.roles.includes("TEACHER")) {
    return actor.roles.includes("ADMIN") && actor.permissions.has("INSTRUCTORS_MANAGE");
  }
  return actor.permissions.has("PEOPLE_MANAGE");
}

/** Roles que `actor` puede dar o quitar. */
export function grantableRoles(actor: Actor): Role[] {
  if (actor.roles.includes("SUPERADMIN")) {
    return ["SUPERADMIN", "ADMIN", "TEACHER", "STUDENT"];
  }
  const roles: Role[] = [];
  if (actor.roles.includes("ADMIN") && actor.permissions.has("INSTRUCTORS_MANAGE")) {
    roles.push("TEACHER");
  }
  if (actor.permissions.has("PEOPLE_MANAGE")) {
    roles.push("STUDENT");
  }
  return roles;
}

/** Permisos que `actor` puede encender o apagar en una persona con `targetRoles`. */
export function grantablePermissions(actor: Actor, targetRoles: Role[]): Permission[] {
  const assignable = assignablePermissions(targetRoles);
  if (actor.roles.includes("SUPERADMIN")) {
    return assignable;
  }
  // Nadie da lo que no tiene.
  return assignable.filter((key) => actor.permissions.has(key));
}

/**
 * Lista final al guardar permisos. Lo que `actor` no puede dar se queda como estaba:
 * ni lo agrega ni lo quita sin querer.
 */
export function mergePermissions(input: {
  requested: Permission[];
  current: Permission[];
  grantable: Permission[];
}): Permission[] {
  const grantable = new Set(input.grantable);
  const requested = new Set(input.requested);
  const current = new Set(input.current);
  return ALL_PERMISSIONS.filter((key) => (grantable.has(key) ? requested.has(key) : current.has(key)));
}
