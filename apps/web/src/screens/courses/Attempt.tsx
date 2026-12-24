"use client";

/** Un intento por dentro: quién lo presentó, cuándo, cuánto tardó, qué contestó y qué era lo correcto. */
import { FileClock, FileX, Hammer, RefreshCw, Timer } from "lucide-react";
import type { AttemptReview, Page as Paged, ReinforcementRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateTime, firstName, minutesText, percentText, plural } from "@/lib/format";
import { useParams, useQuery, useTitle } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { QuestionResult } from "@/parts/question";
import { AttemptPill, Button, Callout, Card, Empty, Facts, Loaded, Meter, Page, PageHeader, Section, Segments, Soft, Stack, TopicBars } from "@/ui";
import styles from "./attempt.module.css";

export default function Attempt() {
  const { id } = useParams<"id">();
  const me = useMe();
  const review = useApi<AttemptReview>(`/admin/attempts/${id}`);
  const attempt = review.data;
  useTitle(attempt ? `Examen de ${attempt.person.name}` : null);
  const back = !can(me, "PEOPLE_VIEW")
    ? { href: "/gestion/cursos", label: "Cursos" }
    : attempt
      ? { href: `/gestion/personas/${attempt.person.id}?vista=examenes`, label: "Su expediente" }
      : { href: "/gestion/personas", label: "Personas" };
  return (
    <Page>
      <PageHeader
        title={attempt?.person.name ?? "Intento de examen"}
        back={back}
        lead={attempt ? `${attempt.quizTitle} · ${attempt.courseTitle}` : null}
        badge={attempt ? <AttemptPill of={attempt.status} /> : null}
      />
      {review.problem?.code === "IN_PROGRESS" ? (
        <Empty
          icon={FileClock}
          title="Todavía lo está presentando"
          action={
            <Button icon={RefreshCw} busy={review.refreshing} onClick={() => void review.reload()}>
              Revisar otra vez
            </Button>
          }
        >
          Sus respuestas se pueden ver cuando lo entregue.
        </Empty>
      ) : (
        <Loaded of={review}>{(data) => (data.status === "VOIDED" ? <Voided attempt={data} /> : <Review attempt={data} />)}</Loaded>
      )}
    </Page>
  );
}

const Voided = ({ attempt: { startedAt } }: { attempt: AttemptReview }) => (
  <Empty icon={FileX} title="Este intento no cuenta">
    Lo empezó el {dateTime(startedAt)} y lo dejó a medias. Se anuló y no tiene calificación.
  </Empty>
);

function Review({ attempt }: { attempt: AttemptReview }) {
  const { topics, passingPercent, timedOut } = attempt;
  return (
    <Stack gap={6}>
      <Pending attempt={attempt} />
      {timedOut ? (
        <Callout tone="warn" icon={Timer} title="Se le acabó el tiempo">
          El examen se entregó solo, con lo que llevaba contestado.
        </Callout>
      ) : null}
      <div className={styles.sheet}>
        <div className={styles.side}>
          <Score attempt={attempt} />
        </div>
        <div className={styles.main}>
          <Stack gap={8}>
            {topics.length > 0 ? (
              <Section title="Cómo le fue por tema">
                <Card>
                  <TopicBars topics={topics} passing={passingPercent} />
                </Card>
              </Section>
            ) : null}
            <Answers attempt={attempt} />
          </Stack>
        </div>
      </div>
    </Stack>
  );
}

/** Si su examen sigue cerrado, de aquí se va directo a reforzarlo. */
function Pending({ attempt: { id, quizId, courseId, person } }: { attempt: AttemptReview }) {
  const me = useMe();
  // Nadie libera el suyo.
  const helps = can(me, "TRAINING_RELEASE") && person.id !== me.id;
  const pending = useApi<Paged<ReinforcementRow>>(helps ? "/reinforcements" : null, { status: "PENDING", courseId, search: person.name });
  const row = pending.data?.items.find((item) => item.person.id === person.id && item.quiz.id === quizId);
  return row ? (
    <Callout
      tone="warn"
      icon={Hammer}
      title={`Falta reforzar a ${firstName(person.name)}`}
      action={
        <Button variant="primary" href={`/gestion/refuerzos/${row.id}`}>
          Ir a su refuerzo
        </Button>
      }
    >
      {row.attemptId === id ? "Reprobó y su examen está cerrado hasta que alguien lo refuerce." : "Después de este intento reprobó otra vez, y su examen está cerrado."}
    </Callout>
  ) : null;
}

function Score({ attempt }: { attempt: AttemptReview }) {
  const { scorePercent, passingPercent, status, questions, startedAt, submittedAt, leftCount, cycle, person } = attempt;
  const score = scorePercent ?? 0;
  const right = questions.filter((question) => question.correct).length;
  const minutes = submittedAt ? (Date.parse(submittedAt) - Date.parse(startedAt)) / 60_000 : null;
  // "9 de 12" con 73% parece un error si no se dice que unas preguntas valen más.
  const weighted = questions.length > 0 && Math.abs((right / questions.length) * 100 - score) >= 1;
  const notes = [
    leftCount > 0 && "Se cuenta cada vez que dejó de ver el examen, también si le entró una llamada o se apagó su pantalla.",
    weighted && "Unas preguntas valen más que otras."
  ].filter(Boolean);
  return (
    <Card>
      <Stack gap={5}>
        <div className={styles.score}>
          <strong>{percentText(score)}</strong>
          <span>
            Se necesita
            <b>{percentText(passingPercent)} o más</b>
          </span>
        </div>
        <Meter value={score} text={null} thick tone={status === "PASSED" ? "ok" : "warn"} marks={[{ at: passingPercent }]} ariaLabel="Calificación" />
        <Facts
          items={[
            ["Aciertos", `${right} de ${questions.length}`],
            submittedAt !== null && ["Lo entregó", dateTime(submittedAt)],
            minutes !== null && ["Tardó", minutes < 1 ? "Menos de 1 min" : minutesText(Math.round(minutes))],
            ["Salió de la app", leftCount === 0 ? "Nunca" : plural(leftCount, "vez", "veces")],
            cycle > 1 && ["Por qué lo presentó", "Renovación"],
            ["Número de empleado", person.employeeCode ? <span className="mono">{person.employeeCode}</span> : null]
          ]}
        />
        {notes.length > 0 ? <Soft small>{notes.join(" ")}</Soft> : null}
      </Stack>
    </Card>
  );
}

/** De entrada solo lo que falló: es lo que hay que hablar con la persona. */
function Answers({ attempt: { questions } }: { attempt: AttemptReview }) {
  const [{ ver }, setQuery] = useQuery({ ver: "" });
  const numbered = questions.map((question, index) => ({ question, number: index + 1 }));
  const wrong = numbered.filter(({ question }) => !question.correct);
  const all = ver === "todas" || wrong.length === 0;
  return (
    <Section title="Sus respuestas" lead={wrong.length === 0 ? "Contestó todo bien." : null}>
      <Stack gap={3}>
        {wrong.length > 0 && wrong.length < questions.length ? (
          <Segments
            label="Qué respuestas ver"
            items={[
              { key: "mal", label: `Falló ${wrong.length}` },
              { key: "todas", label: `Todas, ${questions.length}` }
            ]}
            value={all ? "todas" : "mal"}
            onChange={(next) => setQuery({ ver: next === "todas" ? "todas" : "" })}
          />
        ) : null}
        <Card flush>
          <div className={styles.answers}>
            {(all ? numbered : wrong).map(({ question, number }) => (
              <QuestionResult key={question.id} number={number} question={question} />
            ))}
          </div>
        </Card>
      </Stack>
    </Section>
  );
}
