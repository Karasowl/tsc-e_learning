"use client";

/**
 * Todas las pantallas y su dirección. El código de cada una se trae hasta que se abre.
 *
 * shell    qué hay alrededor
 *            public   antes de entrar: solo la marca
 *            learner  Mi capacitación
 *            staff    Gestión
 *            either   el último de esos dos que estaba usando
 *            focus    nada: la pantalla trae su propio encabezado (clases y examen)
 * allow    quién puede abrirla, además de tener sesión. La API lo comprueba siempre: esto es
 *          para no enseñar una pantalla que va a decir que no.
 */
import { lazy, type ComponentType } from "react";
import type { Me } from "./lib/contract";
import { can, isStaff, isSuperAdmin, seesProgress } from "./lib/session";
import { matchPath } from "./lib/router";

export type Shell = "public" | "learner" | "staff" | "either" | "focus";
type Loader = () => Promise<{ default: ComponentType }>;

export type Route = {
  path: string;
  title: string;
  shell: Shell;
  allow?: (me: Me) => boolean;
  load: Loader;
  Screen: ComponentType;
};

const route = (path: string, title: string, shell: Shell, load: Loader, allow?: Route["allow"]): Route => ({
  path,
  title,
  shell,
  load,
  Screen: lazy(load),
  ...(allow ? { allow } : {})
});

const staff = (path: string, title: string, load: Loader, allow: (me: Me) => boolean = isStaff) =>
  route(path, title, "staff", load, (me) => isStaff(me) && allow(me));

export const ROUTES: Route[] = [
  route("/muestra", "Muestra", "either", () => import("./screens/dev/Muestra")),
  route("/piezas", "Piezas", "either", () => import("./screens/dev/Piezas")),
  // Sin sesión
  route("/entrar", "Entrar", "public", () => import("./screens/account/Login")),
  route("/recuperar", "Recuperar acceso", "public", () => import("./screens/account/Recover")),
  route("/recuperar/:token", "Contraseña nueva", "public", () => import("./screens/account/AccessLink")),
  route("/activar/:token", "Activar cuenta", "public", () => import("./screens/account/AccessLink")),
  route("/verificar", "Comprobar constancia", "public", () => import("./screens/account/Verify")),
  route("/verificar/:code", "Comprobar constancia", "public", () => import("./screens/account/Verify")),

  // De todos
  route("/cambiar-contrasena", "Contraseña nueva", "public", () => import("./screens/account/ChangePassword")),
  route("/perfil", "Mi perfil", "either", () => import("./screens/account/Profile")),
  route("/avisos", "Avisos", "either", () => import("./screens/account/Notices")),

  // Mi capacitación
  route("/inicio", "Inicio", "learner", () => import("./screens/learn/Home")),
  route("/cursos", "Mis cursos", "learner", () => import("./screens/learn/Courses")),
  route("/cursos/:id", "Curso", "either", () => import("./screens/learn/Course")),
  route("/cursos/:id/clase/:lessonId", "Clase", "focus", () => import("./screens/learn/Lesson")),
  route("/examen/:quizId", "Examen", "either", () => import("./screens/exam/Intro")),
  route("/examen/:quizId/presentar", "Examen", "focus", () => import("./screens/exam/Take")),
  route("/resultado/:attemptId", "Resultado", "either", () => import("./screens/exam/Result")),
  route("/crecimiento", "Mi crecimiento", "learner", () => import("./screens/growth/Growth")),
  route("/constancias", "Mis constancias", "learner", () => import("./screens/growth/Certificates")),
  route("/constancias/:id", "Constancia", "either", () => import("./screens/growth/Certificate")),

  // Gestión
  staff("/gestion", "Tablero", () => import("./screens/dashboards/Dashboard")),
  staff("/gestion/cursos", "Cursos", () => import("./screens/courses/Courses")),
  staff("/gestion/cursos/nuevo", "Curso nuevo", () => import("./screens/courses/NewCourse"), (me) => can(me, "COURSES_CREATE")),
  staff("/gestion/cursos/:id", "Curso", () => import("./screens/courses/CourseEditor")),
  staff("/gestion/clases/:id", "Clase", () => import("./screens/courses/LessonEditor")),
  staff("/gestion/examenes/:id", "Examen", () => import("./screens/courses/QuizEditor")),
  staff("/gestion/intentos/:id", "Intento", () => import("./screens/courses/Attempt"), (me) => can(me, "PEOPLE_VIEW", "TRAINING_RELEASE")),

  staff("/gestion/asignaciones", "Asignaciones", () => import("./screens/operations/Assignments"), seesProgress),
  staff("/gestion/refuerzos", "Refuerzos", () => import("./screens/operations/Reinforcements"), (me) => can(me, "TRAINING_RELEASE")),
  staff("/gestion/refuerzos/:id", "Refuerzo", () => import("./screens/operations/Reinforcement"), (me) => can(me, "TRAINING_RELEASE")),
  staff("/gestion/sesiones", "Capacitación en sitio", () => import("./screens/operations/Sessions")),
  staff("/gestion/sesiones/nueva", "Programar capacitación", () => import("./screens/operations/SessionForm"), (me) => can(me, "TRAINING_RELEASE")),
  staff("/gestion/sesiones/:id", "Capacitación en sitio", () => import("./screens/operations/Session")),

  staff("/gestion/personas", "Colaboradores", () => import("./screens/people/People"), (me) => can(me, "PEOPLE_VIEW")),
  staff("/gestion/personas/importar", "Alta de varias personas", () => import("./screens/people/Import"), (me) => can(me, "PEOPLE_MANAGE")),
  staff("/gestion/personas/:id", "Expediente", () => import("./screens/people/Person"), (me) => can(me, "PEOPLE_VIEW")),
  staff("/gestion/puestos", "Puestos", () => import("./screens/people/JobProfiles"), (me) => can(me, "CLIENTS_MANAGE")),
  staff("/gestion/instructores", "Instructores", () => import("./screens/people/Instructors"), (me) => can(me, "INSTRUCTORS_MANAGE")),
  staff("/gestion/equipo", "Administradores", () => import("./screens/people/Team"), isSuperAdmin),

  staff("/gestion/clientes", "Clientes", () => import("./screens/clients/Clients"), (me) => can(me, "CLIENTS_MANAGE", "CLIENT_REPORTS")),
  staff("/gestion/clientes/:id", "Cliente", () => import("./screens/clients/Client"), (me) => can(me, "CLIENTS_MANAGE", "CLIENT_REPORTS")),
  staff("/gestion/servicios", "Servicios", () => import("./screens/clients/Services")),
  staff("/gestion/servicios/:id", "Servicio", () => import("./screens/clients/Service")),
  staff("/gestion/reportes/clientes", "Reportes a clientes", () => import("./screens/clients/Reports"), (me) => can(me, "CLIENT_REPORTS")),
  staff("/gestion/reportes/clientes/nuevo", "Reporte nuevo", () => import("./screens/clients/ReportForm"), (me) => can(me, "CLIENT_REPORTS")),
  staff("/gestion/reportes/clientes/:id", "Reporte a cliente", () => import("./screens/clients/Report"), (me) => can(me, "CLIENT_REPORTS")),

  staff("/gestion/reportes", "Reportes", () => import("./screens/control/Training"), (me) => can(me, "PEOPLE_VIEW")),
  staff("/gestion/constancias", "Constancias", () => import("./screens/certificates/Certificates"), (me) =>
    can(me, "PEOPLE_VIEW", "CERTIFICATES_ISSUE", "CERTIFICATES_DESIGN")
  ),
  staff("/gestion/avisos", "Anuncios y correos", () => import("./screens/control/Announcements"), (me) => can(me, "ANNOUNCEMENTS_PUBLISH")),
  staff("/gestion/bitacora", "Bitácora", () => import("./screens/control/AuditLog"), (me) => can(me, "AUDIT_VIEW")),
  staff("/gestion/ajustes", "Ajustes", () => import("./screens/control/Settings"), isSuperAdmin)
];

export type Match = { route: Route; params: Record<string, string> };

/** La primera que coincide. Las que llevan una palabra fija van antes que las de `:id`. */
export function findRoute(path: string): Match | null {
  for (const candidate of ROUTES) {
    const params = matchPath(candidate.path, path);
    if (params) {
      return { route: candidate, params };
    }
  }
  return null;
}

/** Trae el código de una pantalla antes de abrirla. */
export const loadRoute = (path: string) => findRoute(path)?.route.load();

export const homeOf = (me: Me) => (me.home === "STUDENT" ? "/inicio" : "/gestion");
