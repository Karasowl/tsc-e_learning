/** Insignias: las que ya ganó, y las que siguen con lo que hay que hacer para ganarlas. */
import { useState } from "react";
import { Award, BadgeCheck, ClipboardCheck, Flame, Medal, ShieldCheck, Star, Target, Trophy, type LucideIcon } from "lucide-react";
import type { Growth } from "@/lib/contract";
import { dateLong, dateShort } from "@/lib/format";
import { Button, Card, cx, Dialog, List, ListItem, Section, Stack } from "@/ui";
import styles from "./growth.module.css";

type Badge = Growth["badges"][number];
type Reached = { streakDays: number; accredited: number };

/** Cómo se gana cada una. Lo que cuenta la API es para cuando ya la ganó. */
const BADGES: Record<string, { icon: LucideIcon; how: string; goal?: number; so?: (reached: Reached) => number }> = {
  "examinador-aprobado": { icon: ClipboardCheck, how: "Aprueba un examen." },
  "a-la-primera": { icon: Target, how: "Aprueba un examen en tu primer intento." },
  "examen-perfecto": { icon: Star, how: "Contesta bien todas las preguntas de un examen." },
  "primer-diploma": { icon: Award, how: "Acredita tu primer curso." },
  consignas: { icon: ShieldCheck, how: "Acredita las consignas de tu servicio." },
  "racha-7": { icon: Flame, how: "Termina una clase o un examen siete días seguidos.", goal: 7, so: ({ streakDays }) => streakDays },
  "tres-cursos": { icon: Medal, how: "Acredita tres cursos.", goal: 3, so: ({ accredited }) => accredited },
  "diez-cursos": { icon: Trophy, how: "Acredita diez cursos.", goal: 10, so: ({ accredited }) => accredited }
};

/** "Acredita diez cursos. Llevas 6." */
function howText({ slug, description }: Badge, reached: Reached): string | null {
  const known = BADGES[slug];
  if (!known) {
    return description;
  }
  const so = known.so?.(reached) ?? 0;
  return so > 0 && so < (known.goal ?? 0) ? `${known.how} Llevas ${so}.` : known.how;
}

const NEXT_SHOWN = 3;

export function Badges({ badges, ...reached }: { badges: Badge[] } & Reached) {
  const [open, setOpen] = useState<Badge | null>(null);
  const [all, setAll] = useState(false);
  const earned = badges.filter((badge) => badge.earnedAt !== null);
  const next = badges.filter((badge) => badge.earnedAt === null);
  // Esconder una sola no ahorra nada.
  const shown = all || next.length <= NEXT_SHOWN + 1 ? next : next.slice(0, NEXT_SHOWN);
  return (
    <Section title="Insignias" lead={earned.length > 0 ? `Tienes ${earned.length} de ${badges.length}.` : "Todavía no tienes ninguna. Estas son las primeras que puedes ganar."}>
      <Card flush>
        {earned.length > 0 ? (
          <ul className={styles.medals} aria-label="Las que ya ganaste">
            {earned.map((badge) => (
              <li key={badge.slug}>
                <button type="button" onClick={() => setOpen(badge)}>
                  <Emblem slug={badge.slug} earned />
                  <strong>{badge.title}</strong>
                  <small>{badge.earnedAt ? dateShort(badge.earnedAt) : null}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {next.length > 0 ? (
          <div className={cx(earned.length > 0 && styles.nextBadges)}>
            {earned.length > 0 ? <h3>{next.length === 1 ? "La que sigue" : "Las que siguen"}</h3> : null}
            <List>
              {shown.map((badge) => (
                <ListItem key={badge.slug} start={<Emblem slug={badge.slug} />} title={badge.title} detail={howText(badge, reached)} />
              ))}
            </List>
          </div>
        ) : null}
      </Card>
      {shown.length < next.length ? <Button onClick={() => setAll(true)}>Ver las otras {next.length - shown.length}</Button> : null}
      <Dialog open={open !== null} onClose={() => setOpen(null)} title={open?.title} size="small">
        <Stack gap={4} className={styles.badge ?? ""}>
          <Emblem slug={open?.slug ?? ""} earned />
          <p>{open?.description}</p>
          <small>{open?.earnedAt ? `La ganaste el ${dateLong(open.earnedAt)}.` : null}</small>
        </Stack>
      </Dialog>
    </Section>
  );
}

/** Un escudo con su icono. El que falta lleva solo la orilla, cortada. */
function Emblem({ slug, earned }: { slug: string; earned?: boolean }) {
  const Icon = BADGES[slug]?.icon ?? BadgeCheck;
  return (
    <span className={cx(styles.emblem, earned && styles.earned)} aria-hidden>
      <svg viewBox="0 0 64 70">
        <path d="M32 3 59 12v22c0 16-10 27-27 33C15 61 5 50 5 34V12Z" />
      </svg>
      <Icon />
    </span>
  );
}
