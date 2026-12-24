/** Para quien empieza: el botón a lo que sigue, y qué va a ir apareciendo aquí. */
import { ArrowRight, Award, ChartLine, type LucideIcon } from "lucide-react";
import type { LearnerHome } from "@/lib/contract";
import type { Loadable } from "@/lib/data";
import { Bones, Button, Card, IconTile, Loaded, Section } from "@/ui";
import styles from "./growth.module.css";

/** El mismo paso que pone el inicio. Si por ahora le toca esperar, dice qué, sin botón rojo. */
export function FirstCourse({ home, canPick }: { home: Loadable<LearnerHome>; /** Hay un curso de su ruta que puede empezar. */ canPick: boolean }) {
  return (
    <Loaded of={home} loading={<Bones rows={1} height={56} />}>
      {({ next }) =>
        next === null ? (
          <p>
            Todavía no te asignan cursos. {canPick ? "Mientras, puedes empezar uno de tu ruta de puestos." : "Te avisamos en cuanto tengas el primero."}
          </p>
        ) : (
          <div className={styles.first}>
            <p>
              Lo que sigue: <strong>{next.title}</strong>
            </p>
            {next.kind === "LESSON" || next.kind.startsWith("EXAM") ? (
              <Button variant="primary" size="lg" wide iconEnd={ArrowRight} href={next.href}>
                {next.label}
              </Button>
            ) : (
              <Button wide href="/inicio">
                Ver qué falta
              </Button>
            )}
          </div>
        )
      }
    </Loaded>
  );
}

const COMING: Array<[LucideIcon, string, string]> = [
  [ChartLine, "Lo que dominas", "Al presentar tu primer examen ves tu calificación, los temas que ya sabes y los que te falta reforzar."],
  [Award, "Tus cursos y tus horas", "Cada curso que acreditas suma horas de capacitación y te da una constancia firmada."]
];

export const WhatIsNext = ({ tested }: { /** Ya presentó un examen, y lo que domina ya le sale. */ tested: boolean }) => (
  <Section title="Lo que vas a ver aquí">
    <Card>
      <ul className={styles.coming}>
        {(tested ? COMING.slice(1) : COMING).map(([icon, title, text]) => (
          <li key={title}>
            <IconTile icon={icon} tone="red" />
            <div>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  </Section>
);
