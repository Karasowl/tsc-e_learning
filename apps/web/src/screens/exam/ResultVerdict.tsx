"use client";

/** ¿Aprobó? Se contesta en un segundo: el veredicto, la calificación en grande y el mínimo al lado. */
import type { ReactNode } from "react";
import { Award, CircleCheck, Sparkles, Target, Timer, TriangleAlert } from "lucide-react";
import type { ExamResult } from "@/lib/contract";
import { dateTime, minutesText, numberText, percentText, plural } from "@/lib/format";
import { Button, Buttons, Callout, Card, cx, ExamPill, Facts, Meter, PersonLine, Row, Soft, Stack } from "@/ui";
import { answeredHere } from "./draft";
import styles from "./result.module.css";

export function Verdict({ result, mine, actions }: { result: ExamResult; mine: boolean; actions?: ReactNode }) {
  const { passed, scorePercent, passingPercent, correct, total, durationSec, submittedAt, course, certificate, person, state, preview } = result;
  const Icon = passed ? CircleCheck : Target;
  // "9 de 12" con 73% parece un error si no se dice que unas preguntas valen más.
  const weighted = total > 0 && Math.abs((correct / total) * 100 - scorePercent) >= 1;
  return (
    <Stack gap={4}>
      <Card roomy>
        <Stack gap={5}>
          {mine ? null : (
            <Row between>
              <PersonLine person={person} size={48} />
              <ExamPill of={state} />
            </Row>
          )}
          <div className={styles.verdict}>
            <span className={cx(styles.mark, passed ? styles.passed : styles.short)}>
              <Icon aria-hidden />
            </span>
            <div>
              <h1>{mine ? (passed ? "Aprobaste" : "Esta vez no alcanzó") : passed ? "Aprobó" : "No llegó al mínimo"}</h1>
              <p>Examen de {course.title}</p>
            </div>
          </div>
          <div className={styles.score}>
            <strong>{percentText(scorePercent)}</strong>
            <span>
              Se necesita
              <b>{percentText(passingPercent)} o más</b>
            </span>
          </div>
          <Meter value={scorePercent} text={null} thick tone={passed ? "ok" : "warn"} marks={[{ at: passingPercent }]} ariaLabel="Calificación" />
          {mine && !preview && certificate ? (
            <Button variant="primary" size="lg" wide icon={Award} href={`/constancias/${certificate.id}`}>
              Ver mi constancia
            </Button>
          ) : null}
          <Won result={result} />
          <Facts
            items={[
              ["Aciertos", `${correct} de ${total}`],
              [mine ? "Tardaste" : "Tardó", durationSec < 60 ? "Menos de 1 min" : minutesText(Math.round(durationSec / 60))],
              [mine ? "Lo entregaste" : "Lo entregó", dateTime(submittedAt)]
            ]}
          />
          {weighted ? <Soft small>Unas preguntas valen más que otras.</Soft> : null}
          {actions ? <Buttons stack>{actions}</Buttons> : null}
        </Stack>
      </Card>
      <Missing result={result} mine={mine} />
    </Stack>
  );
}

/** Los puntos de este examen. Solo salen recién entregado. */
function Won({ result: { xpDelta, ascendedTo } }: { result: ExamResult }) {
  return xpDelta > 0 ? (
    <div className={styles.won}>
      <Sparkles aria-hidden />
      <p>
        Ganaste <strong>{numberText(xpDelta)} puntos</strong>
        {ascendedTo ? (
          <>
            {" "}
            y subiste a <strong>{ascendedTo}</strong>
          </>
        ) : null}
      </p>
      <Button variant="quiet" size="sm" href="/crecimiento">
        Ver mi avance
      </Button>
    </div>
  ) : null;
}

/** Lo que pudo bajarle la calificación sin que lo note: el tiempo, y lo que no contestó o no llegó. */
function Missing({ result: { attemptId, timedOut, answered, total }, mine }: { result: ExamResult; mine: boolean }) {
  const blank = total - answered;
  const here = mine ? answeredHere(attemptId) : 0;
  if (!timedOut && blank === 0) {
    return null;
  }
  const left = `${mine ? "Dejaste" : "Dejó"} ${plural(blank, "pregunta", "preguntas")} sin contestar y ${blank === 1 ? "cuenta" : "cuentan"} como error.`;
  return (
    <Callout tone="warn" icon={timedOut ? Timer : TriangleAlert} title={timedOut ? "Se acabó el tiempo" : null}>
      {here > answered
        ? `Contestaste ${plural(here, "pregunta", "preguntas")}, pero sin señal solo ${answered === 1 ? "llegó" : "llegaron"} ${numberText(answered)} a tiempo. Las demás no contaron.`
        : [timedOut ? `El examen se entregó solo con lo que ${mine ? "llevabas" : "llevaba"} contestado.` : null, blank > 0 ? left : null].filter(Boolean).join(" ")}
    </Callout>
  );
}
