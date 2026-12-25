"use client";

/** Cómo está la app hoy, dicho en palabras: correos, teléfonos, constancias, cuentas y espacio. */
import { Award, BellRing, HardDrive, Mail, Users, type LucideIcon } from "lucide-react";
import type { SystemStatus } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { agoText, listText, numberText, plural, sizeText } from "@/lib/format";
import { Bones, Card, IconTile, List, ListItem, Loaded, Pill, Section, type TileTone, type Tone } from "@/ui";

type Line = { key: string; icon: LucideIcon; title: string; detail: string; tone: TileTone & Tone; state: string; href?: string };

const say = (...parts: Array<string | false | null>) => parts.filter(Boolean).join(" ");

function linesOf({ email, push, files, people, certificates: { issued, altered } }: SystemStatus): Line[] {
  const accounts = [
    plural(people.active, "activa", "activas"),
    people.invited > 0 && `${numberText(people.invited)} sin activar`,
    people.disabled > 0 && plural(people.disabled, "suspendida", "suspendidas")
  ].filter((text) => text !== false);
  const waiting = [
    email.pending > 0 && `${numberText(email.pending)} por enviar`,
    email.failed > 0 && `${numberText(email.failed)} que no ${email.failed === 1 ? "salió" : "salieron"}`
  ].filter((text) => text !== false);
  return [
    {
      key: "certificates",
      icon: Award,
      title: "Constancias",
      detail:
        altered > 0
          ? `${plural(altered, "cambió", "cambiaron")} después de emitirse, de ${numberText(issued)}.`
          : issued === 0
            ? "Todavía no se emite ninguna."
            : issued === 1
              ? "La única que hay sigue como se emitió."
              : `Las ${numberText(issued)} constancias siguen como se emitieron.`,
      tone: altered > 0 ? "bad" : "ok",
      state: altered > 0 ? "Revisar hoy" : "En orden",
      href: "/gestion/constancias"
    },
    {
      key: "email",
      icon: Mail,
      title: "Correos",
      detail: say(
        !email.ready && "Mientras se conectan, los avisos llegan dentro de la app.",
        waiting.length > 0 && `Hay ${listText(waiting)}.`,
        // La hora ya termina en punto: "hoy, 6:15 p.m."
        email.ready && (email.lastSentAt ? `El último salió ${agoText(email.lastSentAt)}`.replace(/\.?$/, ".") : "Todavía no sale ninguno.")
      ),
      tone: !email.ready || email.failed > 0 ? "warn" : "ok",
      state: !email.ready ? "Sin conectar" : email.failed > 0 ? "Revisar" : "Funciona",
      href: "/gestion/avisos?vista=correos"
    },
    {
      key: "push",
      icon: BellRing,
      title: "Avisos al teléfono",
      detail: !push.ready
        ? "Mientras se conectan, los avisos se ven al abrir la app."
        : push.devices === 0
          ? "Nadie los ha activado todavía. Cada quien lo hace en su perfil."
          : say(`${plural(push.devices, "teléfono los recibe", "teléfonos los reciben")}.`, push.pending > 0 && `Hay ${numberText(push.pending)} por enviar.`),
      tone: push.ready ? "ok" : "warn",
      state: push.ready ? "Funciona" : "Sin conectar"
    },
    {
      key: "people",
      icon: Users,
      title: "Cuentas",
      detail: `${listText(accounts)}.`,
      tone: "neutral",
      state: numberText(people.active + people.invited + people.disabled),
      href: "/gestion/personas"
    },
    {
      key: "files",
      icon: HardDrive,
      title: "Archivos",
      detail: files.count > 0 ? `${plural(files.count, "guardado", "guardados")} entre videos, imágenes y documentos.` : "Todavía no hay ninguno guardado.",
      tone: "neutral",
      state: sizeText(files.bytes) || "Vacío"
    }
  ];
}

export function SystemState({ of: status }: { of: ReturnType<typeof useApi<SystemStatus>> }) {
  return (
    <Section title="Cómo está la app">
      <Loaded of={status} loading={<Bones rows={5} height={72} />}>
        {(data) => (
          <Card flush>
            <List label="Cómo está la app">
              {linesOf(data).map(({ key, icon, title, detail, tone, state, href }) => (
                <ListItem key={key} start={<IconTile icon={icon} tone={tone} />} title={title} detail={detail} status={<Pill tone={tone}>{state}</Pill>} href={href} />
              ))}
            </List>
          </Card>
        )}
      </Loaded>
    </Section>
  );
}
