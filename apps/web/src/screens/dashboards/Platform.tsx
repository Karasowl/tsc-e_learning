"use client";

/** Lo que solo ve el superadministrador: cuánta gente usa la app y si todo está funcionando. */
import { Award, BellRing, HardDrive, Mail, ShieldAlert, type LucideIcon } from "lucide-react";
import type { SuperadminDashboard, SystemStatus } from "@/lib/contract";
import { agoText, numberText, plural, sizeText } from "@/lib/format";
import { Button, Callout, Card, Facts, IconTile, List, ListItem, Meter, Pill, Section, Stack, type TileTone, type Tone } from "@/ui";

export function Usage({ usage, people }: Pick<SuperadminDashboard, "usage" | "people">) {
  const share = (active: number) => ({
    value: people.active > 0 ? (active / people.active) * 100 : 0,
    text: `${numberText(active)} de ${plural(people.active, "cuenta", "cuentas")}`
  });
  return (
    <Section title="Cuánta gente usa la app">
      <Card>
        <Stack gap={5}>
          <Meter tone="blue" label="En los últimos 7 días" {...share(usage.activeWeek)} />
          <Meter tone="blue" label="En los últimos 30 días" {...share(usage.activeMonth)} />
          <Facts
            items={[
              ["Exámenes terminados en 7 días", numberText(usage.attemptsWeek)],
              ["Constancias emitidas en 30 días", numberText(usage.certificatesMonth)],
              people.invited > 0 && ["Cuentas sin activar", numberText(people.invited)]
            ]}
          />
        </Stack>
      </Card>
    </Section>
  );
}

type Line = { key: string; icon: LucideIcon; title: string; detail: string; tone: TileTone & Tone; state: string; href?: string };

const dots = (...parts: Array<string | false | null>) => parts.filter(Boolean).join(" · ");

/** Cada parte de la app, dicha como se le cuenta a alguien que no la programa. */
function linesOf({ email, push, files, certificates: { issued, altered } }: SystemStatus): Line[] {
  const same = (count: number) => `lo mismo que cuando se ${count === 1 ? "emitió" : "emitieron"}`;
  return [
    {
      key: "certificates",
      icon: Award,
      title: "Constancias",
      detail:
        altered > 0
          ? `${numberText(altered)} de ${numberText(issued)} ya no ${altered === 1 ? "dice" : "dicen"} ${same(altered)}`
          : issued > 0
            ? `${plural(issued, "emitida, y dice", "emitidas, y todas dicen")} ${same(issued)}`
            : "Todavía no se emite ninguna",
      tone: altered > 0 ? "bad" : "ok",
      state: altered > 0 ? "Revisar hoy" : "En orden",
      href: "/gestion/constancias"
    },
    {
      key: "email",
      icon: Mail,
      title: "Correos",
      detail: dots(
        !email.ready && "Mientras se conecta el correo, los avisos llegan dentro de la app",
        email.lastSentAt ? `El último salió ${agoText(email.lastSentAt)}` : email.ready && "Todavía no sale ninguno",
        email.pending > 0 && `${numberText(email.pending)} en espera`
      ),
      tone: email.ready ? "ok" : "warn",
      state: email.ready ? "Funciona" : "Sin conectar",
      href: "/gestion/avisos?vista=correos"
    },
    {
      key: "push",
      icon: BellRing,
      title: "Avisos al teléfono",
      detail: !push.ready
        ? "Mientras se conectan, los avisos se ven al abrir la app"
        : push.devices === 0
          ? "Nadie los ha activado todavía. Cada quien lo hace en su perfil."
          : dots(`Llegan a ${plural(push.devices, "teléfono", "teléfonos")}`, push.pending > 0 && `${numberText(push.pending)} en espera`),
      tone: push.ready ? "ok" : "warn",
      state: push.ready ? "Funciona" : "Sin conectar"
    },
    {
      key: "files",
      icon: HardDrive,
      title: "Espacio",
      detail: files.count > 0 ? `${plural(files.count, "archivo guardado", "archivos guardados")} entre videos, imágenes y documentos` : "Todavía no hay archivos guardados",
      tone: "neutral",
      state: sizeText(files.bytes) || "Vacío"
    }
  ];
}

export const System = ({ status }: { status: SystemStatus }) => (
  <Section title="Cómo está funcionando la app">
    <Card flush>
      <List label="Cómo está funcionando la app">
        {linesOf(status).map(({ key, icon, title, detail, tone, state, href }) => (
          <ListItem key={key} start={<IconTile icon={icon} tone={tone} />} title={title} detail={detail} status={<Pill tone={tone}>{state}</Pill>} href={href} />
        ))}
      </List>
    </Card>
  </Section>
);

/** Va hasta arriba: una constancia que alguien cambió después de emitirse no puede esperar. */
export const Altered = ({ certificates: { altered } }: Pick<SystemStatus, "certificates">) =>
  altered > 0 ? (
    <Callout
      tone="bad"
      icon={ShieldAlert}
      title={`${plural(altered, "constancia cambió", "constancias cambiaron")} después de emitirse`}
      action={
        <Button size="sm" href="/gestion/constancias">
          Ver las constancias
        </Button>
      }
    >
      Sus datos ya no son los que se firmaron. Avísale hoy a quien da soporte a la app y no entregues más hasta saber qué pasó.
    </Callout>
  ) : null;
