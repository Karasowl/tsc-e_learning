/** El rango, los puntos y la racha, con lo que falta para el siguiente. Es la tarjeta del inicio, completa. */
import type { ReactNode } from "react";
import { Check, ChevronDown, Flame } from "lucide-react";
import type { Growth } from "@/lib/contract";
import { numberText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { Card, cx, Meter } from "@/ui";
import styles from "./ladders.module.css";

type Props = Pick<Growth, "rank" | "ranks" | "streak"> & {
  /** Lo que tiene que hacer para ganar sus primeros puntos. */
  action?: ReactNode;
};

const points = (count: number) => plural(count, "punto", "puntos");

export function RankCard({ rank, ranks, streak, action }: Props) {
  const wide = useMedia("(min-width: 768px)");
  return (
    <Card tone="featured" className={styles.rankCard ?? ""}>
      <div className={cx(styles.rank, rank.xp > 0 && styles.spread)}>
        <div className={styles.rankName}>
          <p className={styles.eyebrow}>Rango actual · nivel {rank.level}</p>
          <h2>{rank.name}</h2>
          {rank.xp > 0 ? (
            <>
              <p className={styles.points}>
                <strong>{numberText(rank.xp)}</strong> {rank.xp === 1 ? "punto" : "puntos"}
              </p>
              <Streak {...streak} />
            </>
          ) : (
            <p className={styles.start}>
              Aquí empieza tu historia. Termina una clase y ganas tus primeros puntos.
              {rank.next === null ? null : ` Con ${numberText(rank.next)} llegas al rango ${rank.nextName}.`}
            </p>
          )}
        </div>
        {rank.xp > 0 ? (
          <Meter
            value={rank.percent}
            text={null}
            thick
            ariaLabel="Avance al siguiente rango"
            detail={rank.toNext === null ? "Llegaste al rango más alto" : `${points(rank.toNext)} para el rango ${rank.nextName}`}
          />
        ) : null}
        {action}
      </div>
      {wide ? (
        <div className={styles.ladder}>
          <h3>Los rangos</h3>
          <Ladder ranks={ranks} level={rank.level} />
        </div>
      ) : (
        <details className={styles.ladder}>
          <summary>
            Ver los {ranks.length} rangos
            <ChevronDown aria-hidden />
          </summary>
          <Ladder ranks={ranks} level={rank.level} />
        </details>
      )}
    </Card>
  );
}

function Streak({ days, activeToday }: Growth["streak"]) {
  return (
    <p className={styles.streak}>
      <Flame aria-hidden />
      <span>
        {days > 0 ? <strong>{plural(days, "día de racha", "días de racha")}</strong> : null}
        <small>
          {activeToday
            ? "Hoy ya cumpliste. Vuelve mañana para seguirla."
            : days > 0
              ? "Termina una clase hoy para no perderla."
              : "Termina una clase hoy y empieza tu racha."}
        </small>
      </span>
    </p>
  );
}

/** Los rangos se llaman parecido a los puestos: se dice cómo se ganan y que no son lo mismo. */
function Ladder({ ranks, level }: { ranks: Growth["ranks"]; level: number }) {
  return (
    <>
      <ol className={styles.ranks}>
        {ranks.map((item) => {
          const here = item.level === level;
          return (
            <li key={item.level} className={cx(item.reached && styles.reached, here && styles.here)} aria-current={here ? "step" : undefined}>
              <span className={styles.node}>{item.reached && !here ? <Check aria-label="Ya lo tienes" /> : item.level}</span>
              <span>{item.name}</span>
              <small>{points(item.floor)}</small>
            </li>
          );
        })}
      </ol>
      <p className={styles.aside}>Ganas puntos al terminar clases y acreditar cursos. El rango no cambia tu puesto en TSC.</p>
    </>
  );
}
