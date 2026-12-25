/** En qué va un paso del curso. El dibujo se ve y la palabra se lee en voz alta. */
import { Check, Lock, MapPin, Play, type LucideIcon } from "lucide-react";
import { cx } from "@/ui";
import type { StepState } from "./progress";
import styles from "./steps.module.css";

const LOOK: Record<StepState, { word: string; icon: LucideIcon | null }> = {
  done: { word: "Hecho", icon: Check },
  now: { word: "Es lo que sigue", icon: Play },
  open: { word: "Disponible", icon: null },
  wait: { word: "Pendiente", icon: MapPin },
  closed: { word: "Todavía no se abre", icon: Lock }
};

/** Un paso abierto que no es el que sigue enseña su número o, si no lleva, su `icon`. */
export function StepMark({ state, number, icon }: { state: StepState; number?: number; icon?: LucideIcon }) {
  const { word, icon: usual } = LOOK[state];
  const Icon = usual ?? icon;
  return (
    <span className={cx(styles.mark, styles[state])}>
      {Icon ? <Icon aria-hidden /> : <span aria-hidden>{number}</span>}
      <span className="sr-only">{word}: </span>
    </span>
  );
}
