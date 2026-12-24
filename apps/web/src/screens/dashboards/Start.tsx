"use client";

/** Todavía no hay nada que medir: por dónde se empieza, solo con lo que esa persona puede hacer. */
import { BookOpen, Building2, CalendarPlus, ClipboardList, Signature, UserPlus, type LucideIcon } from "lucide-react";
import type { Me, Permission } from "@/lib/contract";
import { can, useMe } from "@/lib/session";
import { Card, IconTile, List, ListItem, Section } from "@/ui";

type Step = { icon: LucideIcon; title: string; detail: string; href: string; needs?: Permission; done?: (me: Me) => boolean };

const COMPANY: Step[] = [
  { icon: Building2, title: "Agrega a tus clientes y sus servicios", detail: "Así vas a ver cómo va la gente en cada lugar.", href: "/gestion/clientes", needs: "CLIENTS_MANAGE" },
  { icon: UserPlus, title: "Da de alta a tu gente", detail: "Una por una, o todas juntas desde un archivo de Excel.", href: "/gestion/personas", needs: "PEOPLE_MANAGE" },
  { icon: BookOpen, title: "Arma el primer curso", detail: "Con sus clases y su examen.", href: "/gestion/cursos/nuevo", needs: "COURSES_CREATE" },
  { icon: ClipboardList, title: "Asigna los cursos", detail: "A cada quien los de su puesto y su servicio.", href: "/gestion/asignaciones", needs: "ASSIGNMENTS_MANAGE" }
];

const TEACHING: Step[] = [
  { icon: BookOpen, title: "Arma tu primer curso", detail: "Con sus clases y su examen.", href: "/gestion/cursos/nuevo", needs: "COURSES_CREATE" },
  { icon: CalendarPlus, title: "Programa una capacitación en sitio", detail: "Escoge el lugar, el día y a quién le toca.", href: "/gestion/sesiones/nueva", needs: "TRAINING_RELEASE" },
  { icon: Signature, title: "Dibuja tu firma", detail: "Sale en las constancias de los cursos y la capacitación que das.", href: "/perfil", done: (me) => Boolean(me.signatureUrl) }
];

export function Start({ teaching }: { teaching?: boolean }) {
  const me = useMe();
  const steps = (teaching ? TEACHING : COMPANY).filter((step) => (!step.needs || can(me, step.needs)) && !step.done?.(me));
  return (
    <Section
      title="Empieza por aquí"
      lead={
        teaching
          ? "Todavía no tienes cursos ni servicios a tu cargo. En cuanto los tengas, aquí vas a ver a quién atender y cómo va tu gente."
          : "Todavía no hay cursos asignados. En cuanto los haya, aquí vas a ver qué atender y cómo va la capacitación."
      }
    >
      {steps.length > 0 ? (
        <Card flush>
          <List label="Por dónde empezar">
            {steps.map(({ icon, title, detail, href }) => (
              <ListItem key={title} start={<IconTile icon={icon} tone="red" />} title={title} detail={detail} href={href} />
            ))}
          </List>
        </Card>
      ) : null}
    </Section>
  );
}
