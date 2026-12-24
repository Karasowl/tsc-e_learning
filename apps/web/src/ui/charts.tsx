"use client";

/**
 * Cifras, medidores y gráficas. Reglas que ya vienen puestas: una sola escala por gráfica,
 * el color nunca va solo, los números van en color de texto, y toda gráfica se puede ver
 * también como tabla.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChartColumn, Hammer, Table2, type LucideIcon } from "lucide-react";
import type { Compliance, Growth, MonthPoint, TopicScore, TrafficLight } from "@/lib/contract";
import { dateBrief, dateShort, numberText, percentText, plural } from "@/lib/format";
import { Link } from "@/lib/router";
import { IconButton } from "./button";
import styles from "./charts.module.css";
import { cx } from "./cx";
import { LightPill } from "./pill";

export type FillTone = "red" | "blue" | "coral" | "ok" | "warn" | "bad" | "mute";
const FILL: Record<FillTone, string> = {
  red: "var(--red-text)",
  blue: "var(--chart-1)",
  coral: "var(--chart-2)",
  ok: "var(--ok)",
  warn: "var(--warn)",
  bad: "var(--bad)",
  mute: "var(--mute)"
};
const fill = (tone: FillTone) => ({ "--fill": FILL[tone] }) as CSSProperties;
/** El color de cada luz del semáforo en un medidor. */
export const LIGHT_FILL: Record<TrafficLight, FillTone> = { GREEN: "ok", YELLOW: "warn", RED: "bad", NONE: "mute" };
const clamp = (value: number) => Math.min(100, Math.max(0, value));

// ---------------------------------------------------------------------------
// Medidores
// ---------------------------------------------------------------------------

/** Cuánto de algo, de 0 a 100. `mark` es la meta o el mínimo. */
export function Meter({
  value,
  label,
  text,
  detail,
  tone = "red",
  thick,
  marks = [],
  ariaLabel
}: {
  value: number | null;
  label?: ReactNode;
  /** Lo que se lee a la derecha. De costumbre, el porcentaje. Null: nada. */
  text?: ReactNode | null;
  detail?: ReactNode;
  tone?: FillTone;
  thick?: boolean;
  marks?: Array<{ at: number; label?: string }>;
  ariaLabel?: string;
}) {
  const shown = text === undefined ? percentText(value) : text;
  return (
    <div className={styles.meter}>
      {label || shown !== null ? (
        <div className={styles.meterHead}>
          <span className={styles.meterLabel}>{label}</span>
          {shown !== null ? <span className={styles.meterValue}>{shown}</span> : null}
        </div>
      ) : null}
      <div
        className={cx(styles.track, thick && styles.thick)}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(clamp(value ?? 0))}
        aria-valuetext={value === null ? "Sin datos" : percentText(value)}
        aria-label={ariaLabel ?? (typeof label === "string" ? label : "Avance")}
      >
        <div className={styles.fill} style={{ ...fill(tone), width: `${clamp(value ?? 0)}%` }} />
        {marks.map((mark) => (
          <span key={mark.at} className={styles.mark} style={{ left: `${mark.at}%` }} />
        ))}
      </div>
      {marks.some((mark) => mark.label) ? (
        <div className={styles.marks} aria-hidden>
          {marks.map((mark) => (
            <span key={mark.at} className={cx(mark.at > 82 && styles.last)} style={{ left: `${mark.at}%` }}>
              {mark.label}
            </span>
          ))}
        </div>
      ) : null}
      {detail ? <span className={styles.meterDetail}>{detail}</span> : null}
    </div>
  );
}

/** Avance de un curso: una parte por clase. Con muchas clases se vuelve una barra corrida. */
export function StepsMeter({ done, total, tone = "red", label }: { done: number; total: number; tone?: FillTone; label?: string }) {
  if (total === 0 || total > 24) {
    return <Meter value={total === 0 ? 0 : (done / total) * 100} text={null} tone={tone} ariaLabel={label ?? "Avance"} />;
  }
  return (
    <div
      className={styles.segments}
      style={fill(tone)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-valuetext={`${done} de ${total}`}
      aria-label={label ?? "Avance"}
    >
      {Array.from({ length: total }, (_, index) => (
        <span key={index} className={cx(index < done && styles.full)} />
      ))}
    </div>
  );
}

/** Cumplimiento con su semáforo: cuántos acreditados de cuántos asignados. */
export function ComplianceMeter({
  of,
  label,
  noun = ["acreditación", "acreditaciones"],
  thick,
  hidePill,
  compact
}: {
  of: Compliance;
  label?: ReactNode;
  noun?: [string, string];
  thick?: boolean;
  hidePill?: boolean;
  /** Para un renglón de tabla: la cuenta va en la misma línea que el porcentaje. */
  compact?: boolean;
}) {
  const count = of.assigned === 0 ? "Todavía no hay nada asignado" : `${numberText(of.accredited)} de ${plural(of.assigned, ...noun)}`;
  return (
    <Meter
      value={of.percent}
      label={compact ? <span className={styles.meterDetail}>{of.assigned === 0 ? "Nada asignado" : `${numberText(of.accredited)} de ${numberText(of.assigned)}`}</span> : label}
      tone={LIGHT_FILL[of.light]}
      ariaLabel={typeof label === "string" ? label : compact ? `Cumplimiento, ${count}` : "Cumplimiento"}
      text={
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          {percentText(of.percent)}
          {hidePill || of.light === "NONE" ? null : <LightPill of={of.light} />}
        </span>
      }
      {...(compact ? {} : { detail: count })}
      {...(thick ? { thick } : {})}
    />
  );
}

/** Temas, del más flojo al mejor, contra la calificación mínima. */
export function TopicBars({ topics, passing = 80, max }: { topics: TopicScore[]; passing?: number; max?: number }) {
  const sorted = [...topics].sort((a, b) => a.percent - b.percent).slice(0, max ?? topics.length);
  return (
    <div className={styles.topics}>
      {sorted.map((topic) => (
        <Meter
          key={topic.topic}
          label={topic.topic}
          value={topic.percent}
          tone="blue"
          marks={[{ at: passing }]}
          detail={
            <span style={{ display: "flex", flexWrap: "wrap", gap: "2px 12px" }}>
              <span>
                {numberText(topic.correct)} de {plural(topic.total, "acierto", "aciertos")}
              </span>
              {topic.percent < passing ? (
                <span className={styles.weak}>
                  <Hammer aria-hidden />
                  Por reforzar
                </span>
              ) : null}
            </span>
          }
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cifras
// ---------------------------------------------------------------------------

export const Stats = ({ children }: { children: ReactNode }) => <div className={styles.stats}>{children}</div>;

export function Stat({
  label,
  value,
  hint,
  icon: Icon,
  href
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  href?: string;
}) {
  const inside = (
    <>
      <span className={styles.statLabel}>
        {Icon ? <Icon aria-hidden /> : null}
        {label}
      </span>
      <span className={styles.statValue}>{value}</span>
      {hint ? <span className={styles.statHint}>{hint}</span> : null}
    </>
  );
  return href ? (
    <Link href={href} className={styles.stat}>
      {inside}
    </Link>
  ) : (
    <div className={styles.stat}>{inside}</div>
  );
}

// ---------------------------------------------------------------------------
// Gráficas
// ---------------------------------------------------------------------------

type TableView = { head: string[]; rows: Array<Array<string | number>> };

/** Tarjeta de una gráfica: su título dice qué se ve, y el botón la cambia por la tabla. */
export function ChartCard({
  title,
  lead,
  legend,
  table,
  children
}: {
  title: string;
  lead?: ReactNode;
  legend?: Array<{ label: string; tone: FillTone }>;
  table: TableView;
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className={styles.card} aria-label={title}>
      <div className={styles.cardHead}>
        <div>
          <h3>{title}</h3>
          {lead ? <p>{lead}</p> : null}
        </div>
        <IconButton icon={asTable ? ChartColumn : Table2} label={asTable ? "Ver gráfica" : "Ver como tabla"} onClick={() => setAsTable(!asTable)} />
      </div>
      {asTable ? (
        <div className={styles.tableBox}>
          <table className={styles.data}>
            <thead>
              <tr>
                {table.head.map((name) => (
                  <th key={name}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, position) => (
                    <td key={position}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {legend && legend.length > 1 ? (
            <div className={styles.legend}>
              {legend.map((item) => (
                <span key={item.label}>
                  <i className={styles.key} style={fill(item.tone)} />
                  {item.label}
                </span>
              ))}
            </div>
          ) : null}
          {children}
        </>
      )}
    </figure>
  );
}

function useWidth() {
  const element = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!element.current) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry?.contentRect.width ?? 0)));
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  return [element, width] as const;
}

function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  return (
    <div className={styles.tip} role="status" style={{ top: Math.max(0, y - 12), ...(x > width / 2 ? { right: width - x + 14 } : { left: x + 14 }) }}>
      {children}
    </div>
  );
}

const HEIGHT = 208;
const PAD = { top: 14, right: 8, bottom: 26, left: 40 };

const monthName = (month: string, long = false) => {
  const text = new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", month: long ? "long" : "short", ...(long ? { year: "numeric" } : {}) }).format(
    new Date(`${month.slice(0, 7)}-15T12:00:00Z`)
  );
  return text.replace(".", "");
};

/** Tope redondo para la escala, y sus divisiones. */
function scale(max: number): number[] {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((size) => max / size <= 4) ?? Math.ceil(max / 4);
  const top = Math.max(step, Math.ceil(max / step) * step);
  return Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step);
}

/** Barra con la punta redonda y la base recta. */
function barPath(x: number, y: number, width: number, height: number) {
  const round = Math.min(4, width / 2, height);
  return `M${x},${y + height}V${y + round}Q${x},${y} ${x + round},${y}H${x + width - round}Q${x + width},${y} ${x + width},${y + round}V${y + height}Z`;
}

/** Acreditados y reprobados por mes. */
export function MonthsChart({ months, title = "Exámenes por mes" }: { months: MonthPoint[]; title?: string }) {
  const [element, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const ticks = scale(Math.max(1, ...months.flatMap((month) => [month.accredited, month.failed])));
  const top = ticks.at(-1) ?? 1;
  const plotWidth = Math.max(0, width - PAD.left - PAD.right);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const band = plotWidth / Math.max(1, months.length);
  const bar = Math.max(3, Math.min(22, (band - 10) / 2));
  const yOf = (value: number) => PAD.top + plotHeight * (1 - value / top);
  const current = active === null ? undefined : months[active];
  // En pantallas angostas, un mes sí y otro no: los nombres no se enciman.
  const every = Math.ceil(34 / Math.max(1, band));
  return (
    <ChartCard
      title={title}
      lead="Acreditaciones y exámenes reprobados de cada mes"
      legend={[
        { label: "Acreditaciones", tone: "blue" },
        { label: "Reprobados", tone: "coral" }
      ]}
      table={{
        head: ["Mes", "Acreditaciones", "Reprobados", "Personas"],
        rows: months.map((month) => [monthName(month.month, true), ...[month.accredited, month.failed, month.people].map(numberText)])
      }}
    >
      <div ref={element} className={styles.plot} style={{ height: HEIGHT }} onPointerLeave={() => setActive(null)}>
        {width > 0 ? (
          <svg width={width} height={HEIGHT} role="group" aria-label={title}>
            {ticks.map((tick) => (
              <g key={tick} aria-hidden>
                <line className={styles.gridline} x1={PAD.left} x2={width - PAD.right} y1={yOf(tick)} y2={yOf(tick)} />
                <text x={PAD.left - 8} y={yOf(tick) + 4} textAnchor="end">
                  {numberText(tick)}
                </text>
              </g>
            ))}
            {months.map((month, index) => {
              const center = PAD.left + band * (index + 0.5);
              return (
                <g key={month.month} aria-hidden className={cx(styles.bar, active !== null && active !== index && styles.dim)}>
                  {month.accredited > 0 ? (
                    <path d={barPath(center - bar - 1, yOf(month.accredited), bar, yOf(0) - yOf(month.accredited))} fill="var(--chart-1)" />
                  ) : null}
                  {month.failed > 0 ? (
                    <path d={barPath(center + 1, yOf(month.failed), bar, yOf(0) - yOf(month.failed))} fill="var(--chart-2)" />
                  ) : null}
                  {(months.length - 1 - index) % every === 0 ? (
                    <text x={center} y={HEIGHT - 6} textAnchor="middle">
                      {monthName(month.month)}
                    </text>
                  ) : null}
                </g>
              );
            })}
            {months.map((month, index) => (
              <rect
                key={month.month}
                className={styles.hit}
                x={PAD.left + band * index}
                y={PAD.top}
                width={band}
                height={plotHeight + PAD.bottom}
                role="img"
                tabIndex={0}
                aria-label={`${monthName(month.month, true)}: ${numberText(month.accredited)} acreditaciones, ${numberText(month.failed)} exámenes reprobados`}
                onPointerEnter={() => setActive(index)}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
              />
            ))}
          </svg>
        ) : null}
        {current && active !== null ? (
          <Tip x={PAD.left + band * (active + 0.5)} y={PAD.top + 8} width={width}>
            <strong>{monthName(current.month, true)}</strong>
            <div style={fill("blue")}>
              <i className={styles.key} />
              Acreditaciones <b>{numberText(current.accredited)}</b>
            </div>
            <div style={fill("coral")}>
              <i className={styles.key} />
              Reprobados <b>{numberText(current.failed)}</b>
            </div>
            <div>
              Personas <b>{numberText(current.people)}</b>
            </div>
          </Tip>
        ) : null}
      </div>
    </ChartCard>
  );
}

/** Las calificaciones de una persona, de la primera a la más nueva, contra el mínimo. */
export function ScoresChart({
  scores,
  passing = 80,
  title = "Tus calificaciones"
}: {
  scores: Growth["scores"];
  passing?: number;
  title?: string;
}) {
  const [element, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const plotWidth = Math.max(0, width - PAD.left - PAD.right - 8);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const xOf = (index: number) => PAD.left + 8 + (scores.length === 1 ? plotWidth / 2 : (plotWidth * index) / (scores.length - 1));
  const yOf = (value: number) => PAD.top + plotHeight * (1 - value / 100);
  const current = active === null ? undefined : scores[active];
  const nearest = (clientX: number) => {
    const left = element.current?.getBoundingClientRect().left ?? 0;
    const distance = scores.map((_, index) => Math.abs(xOf(index) - (clientX - left)));
    setActive(distance.indexOf(Math.min(...distance)));
  };
  const first = scores[0];
  const last = scores.at(-1);
  return (
    <ChartCard
      title={title}
      lead={`Cada punto es un examen presentado. El mínimo es ${percentText(passing)}.`}
      table={{
        head: ["Examen", "Fecha", "Calificación"],
        rows: scores.map((score) => [score.courseTitle, dateShort(score.date), percentText(score.scorePercent)])
      }}
    >
      <div
        ref={element}
        className={styles.plot}
        style={{ height: HEIGHT, touchAction: "pan-y" }}
        onPointerMove={(event) => nearest(event.clientX)}
        onPointerDown={(event) => nearest(event.clientX)}
        onPointerLeave={() => setActive(null)}
      >
        {width > 0 ? (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            tabIndex={0}
            aria-label={`${title}. Con las flechas se recorre examen por examen.`}
            onKeyDown={(event) => {
              const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
              if (step) {
                event.preventDefault();
                setActive((index) => Math.min(scores.length - 1, Math.max(0, (index ?? (step > 0 ? -1 : scores.length)) + step)));
              }
            }}
            onBlur={() => setActive(null)}
          >
            {[0, 50, 100].map((tick) => (
              <g key={tick}>
                <line className={styles.gridline} x1={PAD.left} x2={width - PAD.right} y1={yOf(tick)} y2={yOf(tick)} />
                <text x={PAD.left - 8} y={yOf(tick) + 4} textAnchor="end">
                  {tick}%
                </text>
              </g>
            ))}
            <line className={styles.limit} x1={PAD.left} x2={width - PAD.right} y1={yOf(passing)} y2={yOf(passing)} />
            <text x={PAD.left - 8} y={yOf(passing) + 4} textAnchor="end">
              {passing}%
            </text>
            {scores.length > 1 ? (
              <path
                d={scores.map((score, index) => `${index ? "L" : "M"}${xOf(index)},${yOf(score.scorePercent)}`).join("")}
                fill="none"
                stroke="var(--chart-1)"
                strokeWidth={2}
                strokeLinejoin="round"
              />
            ) : null}
            {scores.map((score, index) => (
              // Reprobado va hueco: se distingue también sin color.
              <circle
                key={index}
                cx={xOf(index)}
                cy={yOf(score.scorePercent)}
                r={active === index ? 7 : 5}
                fill={score.passed ? "var(--chart-1)" : "var(--card)"}
                stroke={score.passed ? "var(--card)" : "var(--chart-2)"}
                strokeWidth={2}
              />
            ))}
            {first ? (
              <text x={PAD.left} y={HEIGHT - 6}>
                {dateBrief(first.date)}
              </text>
            ) : null}
            {last && scores.length > 1 ? (
              <text x={width - PAD.right} y={HEIGHT - 6} textAnchor="end">
                {dateBrief(last.date)}
              </text>
            ) : null}
          </svg>
        ) : null}
        {current && active !== null ? (
          <Tip x={xOf(active)} y={Math.min(yOf(current.scorePercent), HEIGHT - 110)} width={width}>
            <strong>{percentText(current.scorePercent)}</strong>
            {current.courseTitle}
            <br />
            {dateShort(current.date)}, {current.passed ? "aprobado" : "reprobado"}
          </Tip>
        ) : null}
      </div>
    </ChartCard>
  );
}
