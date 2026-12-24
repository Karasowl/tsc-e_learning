"use client";

/**
 * El reporte como lo va a ver el cliente. Es la misma hoja antes y después de guardarlo, con el
 * orden y las palabras del archivo que se le manda. Los avisos para quien lo prepara no van aquí.
 */
import { useState, type ReactNode } from "react";
import type { ClientReportData, IsoDate, TopicScore, TrafficLight } from "@/lib/contract";
import { dateLong, dateShort, plural } from "@/lib/format";
import { Shield } from "@/shell/brand";
import { cx } from "@/ui";
import { periodText } from "./words";
import styles from "./report-sheet.module.css";

/** Como en el archivo: "83 %", sin redondear hacia arriba. */
const percent = (value: number) => `${Math.floor(value * 10 + 1e-9) / 10}\u00a0%`;
/** Ni el signo ni el año se quedan solos en el renglón de abajo. */
const together = (text: string) => text.replace(/(\d) %/g, "$1\u00a0%");
const day = (iso: IsoDate) => dateShort(iso).replaceAll(" ", "\u00a0");
const list = new Intl.ListFormat("es", { type: "conjunction" });
/** Con el mínimo de costumbre para aprobar un examen, un tema ya se domina. */
const MASTERED = 80;

export function ReportSheet({ data }: { data: ClientReportData }) {
  const { title, clientName, serviceNames, summary, courses, people, topics, sessions, pending } = data;
  const services = list.format(serviceNames);
  const papers = (people ?? []).flatMap((person) => person.certificates.map((paper) => ({ ...paper, name: person.name })));
  const check = `${location.host}/verificar`;
  return (
    <div className={styles.wrap}>
      <article className={styles.sheet} aria-label={title}>
        <header>
          <div>
            <p className={styles.kicker}>Reporte de capacitación</p>
            <h2>{title}</h2>
            {clientName ? <p>{clientName}</p> : null}
            {services && services !== clientName ? <p>{`${serviceNames.length === 1 ? "Servicio" : "Servicios"}: ${services}`}</p> : null}
            <p>{`Periodo: ${periodText(data.from, data.to)}`}</p>
            <p>{`Preparado el ${dateLong(data.generatedAt)}`}</p>
          </div>
          <Shield height={64} />
        </header>
        {data.intro ? <p className={styles.text}>{data.intro}</p> : null}
        {summary ? <Summary of={summary} /> : null}
        {data.plan ? (
          <Block part="plan" title="Plan de trabajo">
            <p className={styles.text}>{data.plan}</p>
          </Block>
        ) : null}
        {courses ? <Courses items={courses} /> : null}
        {people ? <People items={people} several={serviceNames.length > 1} /> : null}
        {papers.length > 0 ? (
          <Block part="certificates" title="Constancias emitidas en el periodo" note={`Cada folio se puede comprobar en ${check}`}>
            <Table
              label="Constancias emitidas en el periodo"
              rows={papers}
              columns={[
                { title: "Colaborador y curso", cell: (paper) => <Named detail={paper.courseTitle}>{paper.name}</Named> },
                { title: "Folio", tight: true, cell: (paper) => <span className={styles.folio}>{paper.folio}</span> },
                {
                  title: "Emitida",
                  tight: true,
                  cell: (paper) => (
                    <>
                      {day(paper.issuedAt)}
                      <small>{paper.validUntil ? `Vigente hasta ${day(paper.validUntil)}` : "No caduca"}</small>
                    </>
                  )
                },
                papers.some((paper) => paper.scorePercent !== null) && {
                  title: "Calificación",
                  tight: true,
                  right: true,
                  cell: (paper) => (paper.scorePercent === null ? null : percent(paper.scorePercent))
                }
              ]}
            />
          </Block>
        ) : null}
        {topics?.length ? <Topics items={topics} /> : null}
        {sessions?.length ? (
          <Block part="sessions" title="Capacitación en sitio">
            <Table
              label="Capacitación en sitio"
              rows={sessions}
              columns={[
                {
                  title: "Sesión y temas",
                  cell: (session) => <Named detail={session.topics.length > 0 ? list.format(session.topics) : null}>{session.title}</Named>
                },
                { title: "Fecha", tight: true, cell: (session) => day(session.startsAt) },
                sessions.some((session) => session.place) && { title: "Lugar", cell: (session) => session.place },
                sessions.some((session) => session.instructorName) && { title: "Impartió", cell: (session) => session.instructorName },
                { title: "Asistentes", tight: true, right: true, cell: (session) => session.attended }
              ]}
            />
          </Block>
        ) : null}
        {pending ? <Pending of={pending} /> : null}
        <Block part="scope" title="Alcance">
          <p className={styles.text}>{data.scopeNote}</p>
          {papers.length > 0 ? <p className={styles.text}>{`Para comprobar una constancia, escribe su folio en ${check}`}</p> : null}
        </Block>
        <footer>{["TSC Private Security Consulting", clientName].filter(Boolean).join(". ")}</footer>
      </article>
    </div>
  );
}

export type SheetPart = "summary" | "plan" | "courses" | "people" | "certificates" | "topics" | "sessions" | "pending" | "scope";

function Block({ part, title, note, children }: { part: SheetPart; title: string; note?: string; children: ReactNode }) {
  return (
    <section data-part={part}>
      <h3>{title}</h3>
      {note ? <p className={styles.note}>{note}</p> : null}
      {children}
    </section>
  );
}

const Named = ({ children, detail }: { children: ReactNode; detail: string | null }) => (
  <>
    <strong>{children}</strong>
    {detail ? <small>{detail}</small> : null}
  </>
);

const TONE: Record<TrafficLight, string | undefined> = { GREEN: styles.green, YELLOW: styles.yellow, RED: styles.red, NONE: undefined };

function Summary({ of: { compliance, people, certificates, hours, verdict } }: { of: NonNullable<ClientReportData["summary"]> }) {
  const numbers: Array<[ReactNode, string, string | undefined] | null> = [
    [
      compliance.percent === null ? "Sin medir" : percent(compliance.percent),
      `Cumplimiento: ${compliance.accredited} de ${compliance.assigned} acreditaciones requeridas`,
      TONE[compliance.light]
    ],
    [people, people === 1 ? "Colaborador" : "Colaboradores", undefined],
    certificates > 0 ? [certificates, "Constancias emitidas en el periodo", undefined] : null,
    hours > 0 ? [hours, "Horas de capacitación que respaldan esas constancias", undefined] : null
  ];
  return (
    <Block part="summary" title="Resumen">
      <ul className={styles.numbers}>
        {numbers.map((number) =>
          number ? (
            <li key={number[1]} className={number[2]}>
              <strong>{number[0]}</strong>
              <span>{number[1]}</span>
            </li>
          ) : null
        )}
      </ul>
      <p className={styles.verdict}>{together(verdict)}</p>
    </Block>
  );
}

type BarRow = { label: string; percent: number | null; light: TrafficLight; detail?: string };

const Bars = ({ rows }: { rows: BarRow[] }) => (
  <ul className={styles.bars}>
    {rows.map((row, index) => (
      <li key={index} className={TONE[row.light]}>
        <span>{row.label}</span>
        <span className={styles.value}>
          {row.detail ? <small>{row.detail}</small> : null}
          <strong>{row.percent === null ? "Sin medir" : percent(row.percent)}</strong>
        </span>
        <span className={styles.track} aria-hidden>
          <span style={{ width: `${row.percent ?? 0}%` }} />
        </span>
      </li>
    ))}
  </ul>
);

function Courses({ items }: { items: NonNullable<ClientReportData["courses"]> }) {
  const groups = [
    { title: "Consignas del servicio", rows: items.filter((item) => item.kind === "SITE_ORDERS") },
    { title: "Cursos", rows: items.filter((item) => item.kind === "COURSE") }
  ].filter((group) => group.rows.length > 0);
  return (
    <Block part="courses" title="Avance por curso" note="Colaboradores que lo tienen acreditado y vigente, de los que lo necesitan.">
      {groups.length === 0 ? <p className={styles.note}>No hubo cursos que medir en este periodo.</p> : null}
      {groups.map(({ title, rows }) => (
        <div key={title} className={styles.group}>
          {groups.length > 1 ? <h4>{title}</h4> : null}
          <Bars
            rows={rows.map(({ title: label, compliance, averageScore }) => ({
              label: averageScore === null ? label : `${label}. Calificación promedio: ${percent(averageScore)}`,
              percent: compliance.percent,
              light: compliance.light,
              detail: `${compliance.accredited} de ${compliance.assigned}`
            }))}
          />
        </div>
      ))}
    </Block>
  );
}

/** Llegan del más flojo al mejor. Lo que se domina se cuenta al revés, empezando por lo mejor. */
function Topics({ items }: { items: TopicScore[] }) {
  const groups: Array<{ title: string; light: TrafficLight; rows: TopicScore[] }> = [
    { title: "Se dominan", light: "GREEN", rows: items.filter((item) => item.percent >= MASTERED).reverse() },
    { title: "Los vamos a reforzar", light: "YELLOW", rows: items.filter((item) => item.percent < MASTERED) }
  ];
  return (
    <Block part="topics" title="Temas" note="Respuestas correctas en los exámenes del periodo, por tema.">
      {groups.map(({ title, light, rows }) =>
        rows.length > 0 ? (
          <div key={title} className={styles.group}>
            <h4>{title}</h4>
            <Bars rows={rows.map((row) => ({ label: row.topic, percent: row.percent, light }))} />
          </div>
        ) : null
      )}
    </Block>
  );
}

function People({ items, several }: { items: NonNullable<ClientReportData["people"]>; several: boolean }) {
  if (items.length === 0) {
    return (
      <Block part="people" title="Colaboradores">
        <p className={styles.note}>Nadie trabajó en el servicio durante este periodo.</p>
      </Block>
    );
  }
  return (
    <Block part="people" title="Colaboradores">
      <Table
        label="Colaboradores"
        rows={items}
        columns={[
          { title: "Colaborador", cell: (person) => <Named detail={person.jobTitle}>{person.name}</Named> },
          several && { title: "Servicio", cell: (person) => person.serviceName },
          {
            title: "Cursos al día",
            tight: true,
            cell: (person) =>
              person.required === 0 ? "Sin cursos que medir" : <span className={cx(person.ready && styles.ready)}>{`${person.accredited} de ${person.required}`}</span>
          },
          items.some((person) => person.averageScore !== null) && {
            title: "Calificación",
            tight: true,
            right: true,
            cell: (person) => (person.averageScore === null ? null : percent(person.averageScore))
          }
        ]}
      />
    </Block>
  );
}

function Pending({ of: { count, items, onTime } }: { of: NonNullable<ClientReportData["pending"]> }) {
  const inTime = onTime
    ? `${plural(onTime.people, "colaborador está terminando", "colaboradores están terminando")} ${plural(onTime.courses, "curso", "cursos")} dentro de su plazo.`
    : null;
  if (count === 0) {
    return (
      <Block part="pending" title="Seguimiento">
        <p className={styles.text}>{["No hay casos por reforzar ni fuera de plazo.", inTime].filter(Boolean).join(" ")}</p>
      </Block>
    );
  }
  const named = items.some((item) => item.name !== null);
  return (
    <Block part="pending" title="Seguimiento" note={`${plural(count, "colaborador", "colaboradores")}, cada caso con lo que sigue.`}>
      <Table
        label="Seguimiento"
        rows={items}
        columns={[
          { title: named ? "Colaborador" : "Casos", cell: (item) => (item.name === null ? <Named detail={null}>{item.situation}</Named> : <Named detail={item.situation}>{item.name}</Named>) },
          { title: "Curso", full: true, cell: (item) => item.courseTitle },
          { title: "Lo que sigue", full: true, cell: (item) => item.plan },
          { title: "Fecha", tight: true, cell: (item) => (item.date ? day(item.date) : "Por definir") }
        ]}
      />
      {inTime ? <p className={styles.text}>{`Además, ${inTime}`}</p> : null}
    </Block>
  );
}

type Column<Row> = {
  title: string;
  right?: boolean;
  /** Un dato corto, que nunca se parte: folio, fecha o calificación. */
  tight?: boolean;
  /** Ocupa todo el ancho de la ficha, para lo que suele ser largo. */
  full?: boolean;
  cell: (row: Row) => ReactNode;
};

/** Con más de quince renglones, en pantalla solo salen diez: si no, nadie llega a lo que sigue. */
const LONG = 15;
const SHORT = 10;

/** En una hoja angosta cada renglón se acomoda como ficha: por eso los papeles de la tabla van escritos. */
function Table<Row>({ label, rows, columns }: { label: string; rows: Row[]; columns: Array<Column<Row> | false> }) {
  const [whole, setWhole] = useState(false);
  const long = rows.length > LONG;
  const shown = columns.filter((column) => column !== false);
  return (
    <>
      <table role="table" aria-label={label} data-columns={shown.length}>
        <thead role="rowgroup">
          <tr role="row">
            {shown.map((column) => (
              <th key={column.title} role="columnheader" className={cx(column.right && styles.right, column.tight && styles.tight)}>
                {column.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.slice(0, long && !whole ? SHORT : undefined).map((row, index) => (
            <tr key={index} role="row">
              {shown.map((column) => {
                const content = column.cell(row);
                return (
                  <td key={column.title} role="cell" data-title={column.title} className={cx(column.right && styles.right, column.tight && styles.tight, column.full && styles.full, content === null && styles.empty)}>
                    <span>{content}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {long ? (
        <p className={styles.long}>
          <button type="button" aria-expanded={whole} onClick={() => setWhole(!whole)}>
            {whole ? "Ver menos" : `Ver la lista completa (${rows.length})`}
          </button>
          {whole ? null : <small>En el archivo sale completa.</small>}
        </p>
      ) : null}
    </>
  );
}
