/** Qué hay en cada menú y quién lo ve. */
import {
  Award,
  BookOpen,
  Building2,
  ChartColumn,
  CircleUserRound,
  ClipboardList,
  FileText,
  GraduationCap,
  History,
  House,
  LayoutDashboard,
  LifeBuoy,
  MapPin,
  Megaphone,
  Milestone,
  Presentation,
  Settings,
  ShieldCheck,
  TrendingUp,
  Users,
  type LucideIcon
} from "lucide-react";
import type { Me } from "@/lib/contract";
import { can, isAdmin, isSuperAdmin, seesProgress } from "@/lib/session";

export type NavItem = {
  href: string;
  label: string;
  /** Nombre corto para la barra de abajo. */
  short?: string;
  icon: LucideIcon;
  allow?: (me: Me) => boolean;
  /** Otras direcciones que también la encienden. */
  also?: string[];
};
export type NavGroup = { title: string | null; items: NavItem[] };

export const LEARNER_NAV: NavItem[] = [
  { href: "/inicio", label: "Inicio", icon: House },
  { href: "/cursos", label: "Cursos", icon: BookOpen, also: ["/examen", "/resultado"] },
  { href: "/crecimiento", label: "Mi crecimiento", short: "Avance", icon: TrendingUp },
  { href: "/constancias", label: "Constancias", icon: Award },
  { href: "/perfil", label: "Mi perfil", short: "Perfil", icon: CircleUserRound }
];

const STAFF_NAV: NavGroup[] = [
  { title: null, items: [{ href: "/gestion", label: "Tablero", icon: LayoutDashboard }] },
  {
    title: "Operación",
    items: [
      { href: "/gestion/cursos", label: "Cursos", icon: BookOpen, also: ["/gestion/clases", "/gestion/examenes", "/gestion/intentos"] },
      { href: "/gestion/asignaciones", label: "Asignaciones", icon: ClipboardList, allow: seesProgress },
      { href: "/gestion/refuerzos", label: "Refuerzos", icon: LifeBuoy, allow: (me) => can(me, "TRAINING_RELEASE") },
      { href: "/gestion/sesiones", label: "Capacitación en sitio", short: "En sitio", icon: Presentation },
      {
        href: "/gestion/constancias",
        label: "Constancias",
        icon: Award,
        allow: (me) => can(me, "PEOPLE_VIEW", "CERTIFICATES_ISSUE", "CERTIFICATES_DESIGN")
      }
    ]
  },
  {
    title: "Personas",
    items: [
      { href: "/gestion/personas", label: "Colaboradores", short: "Personas", icon: Users, allow: (me) => can(me, "PEOPLE_VIEW") },
      { href: "/gestion/instructores", label: "Instructores", icon: GraduationCap, allow: (me) => can(me, "INSTRUCTORS_MANAGE") },
      { href: "/gestion/equipo", label: "Administradores", icon: ShieldCheck, allow: isSuperAdmin },
      { href: "/gestion/puestos", label: "Puestos", icon: Milestone, allow: (me) => can(me, "CLIENTS_MANAGE") }
    ]
  },
  {
    title: "Clientes",
    items: [
      { href: "/gestion/servicios", label: "Servicios", icon: MapPin },
      { href: "/gestion/clientes", label: "Clientes", icon: Building2, allow: (me) => can(me, "CLIENTS_MANAGE", "CLIENT_REPORTS") },
      { href: "/gestion/reportes/clientes", label: "Reportes a clientes", icon: FileText, allow: (me) => can(me, "CLIENT_REPORTS") }
    ]
  },
  {
    title: "Inteligencia",
    items: [
      { href: "/gestion/reportes", label: "Reportes", icon: ChartColumn, allow: (me) => can(me, "PEOPLE_VIEW") },
      { href: "/gestion/avisos", label: "Anuncios y correos", icon: Megaphone, allow: (me) => can(me, "ANNOUNCEMENTS_PUBLISH") },
      { href: "/gestion/bitacora", label: "Bitácora", icon: History, allow: (me) => can(me, "AUDIT_VIEW") },
      { href: "/gestion/ajustes", label: "Ajustes", icon: Settings, allow: isSuperAdmin }
    ]
  }
];

/** El menú de gestión con solo lo que esa persona puede abrir. */
export const staffNav = (me: Me): NavGroup[] =>
  STAFF_NAV.map((group) => ({ ...group, items: group.items.filter((item) => item.allow?.(me) ?? true) })).filter((group) => group.items.length > 0);

/** Lo que más se usa parado en un servicio con el teléfono en la mano. Lo demás va en "Más". */
export function quickNav(me: Me): NavItem[] {
  const all = staffNav(me).flatMap((group) => group.items);
  const wanted = isAdmin(me)
    ? ["/gestion", "/gestion/refuerzos", "/gestion/personas", "/gestion/asignaciones", "/gestion/cursos", "/gestion/sesiones"]
    : ["/gestion", "/gestion/cursos", "/gestion/refuerzos", "/gestion/sesiones", "/gestion/asignaciones"];
  return wanted.flatMap((href) => all.find((item) => item.href === href) ?? []).slice(0, 4);
}

/** Cuál va encendida: la dirección más larga que contenga a la actual. */
export function activeItem(items: NavItem[], path: string): NavItem | undefined {
  const reach = (item: NavItem) =>
    Math.max(
      ...[item.href, ...(item.also ?? [])].map((href) =>
        path === href || (href !== "/gestion" && path.startsWith(`${href}/`)) ? href.length : 0
      )
    );
  return items.filter((item) => reach(item) > 0).sort((a, b) => reach(b) - reach(a))[0];
}
