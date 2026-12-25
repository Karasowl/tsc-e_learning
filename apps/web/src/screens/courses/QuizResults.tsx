"use client";

/** Cómo le va a la gente en el examen: qué fallan y qué escogen por error, para arreglar la pregunta o la clase. */
import { useState } from "react";
import { ChartNoAxesColumn, Check, ChevronDown, CircleCheck, ClipboardCheck, SquarePen, Target, Timer, TriangleAlert } from "lucide-react";
import type { QuizStats } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { minutesText, numberText, percentText, plural } from "@/lib/format";
import { Button, Card, Empty, Loaded, Meter, Section, Stack, Stat, Stats, TopicBars } from "@/ui";
import type { Quiz } from "./quiz-words";
import { Desk } from "./QuizSummary";
import styles from "./quiz.module.css";

const FIRST = 6;

export function QuizResults({ quiz, onEdit }: { quiz: Quiz; onEdit: (id: string) => void }) {
  const stats = useApi<QuizStats>(`/admin/quizzes/${quiz.id}/stats`);
  return (
    <Loaded
      of={stats}
      empty={({ attempts }) =>
        attempts === 0 && (
          <Empty icon={ChartNoAxesColumn} title="Todavía nadie lo presenta">
            Aquí vas a ver cuántos aprueban, qué preguntas fallan más y qué escogen por error.
          </Empty>
        )
      }
    >
      {(data) => <Results stats={data} quiz={quiz} onEdit={onEdit} />}
    </Loaded>
  );
}

function Results({ stats, quiz, onEdit }: { stats: QuizStats; quiz: Quiz; onEdit: (id: string) => void }) {
  const { attempts, passed, averageScore, averageMinutes, questions, topics } = stats;
  const [all, setAll] = useState(false);
  const failed = questions.filter((question) => question.correctPercent < 100);
  const shown = all ? questions : failed.slice(0, FIRST);
  return (
    <Stack gap={8}>
      <Stats>
        <Stat icon={CircleCheck} label="Aprueban" value={percentText((passed / attempts) * 100)} hint={`${numberText(passed)} de ${plural(attempts, "intento", "intentos")}`} />
        <Stat icon={Target} label="Promedio" value={percentText(averageScore)} hint={`Se aprueba con ${percentText(quiz.passingPercent)}`} />
        <Stat
          icon={Timer}
          label="Tardan"
          value={averageMinutes === null ? "Sin datos" : minutesText(Math.max(1, Math.round(averageMinutes)))}
          hint={quiz.timeLimitMin ? `Tienen ${minutesText(quiz.timeLimitMin)}` : "Sin límite de tiempo"}
        />
      </Stats>
      <Desk
        side={
          topics.length > 0 ? (
            <Section title="Por tema">
              <Card>
                <TopicBars topics={topics} passing={quiz.passingPercent} />
              </Card>
            </Section>
          ) : null
        }
      >
        <Section
          title="Lo que más fallan"
          lead="Si muchos escogen la misma equivocada, revisa si la pregunta se presta a confusión o si la clase no lo deja claro."
        >
          {shown.length > 0 ? (
            <ol className={styles.list}>
              {shown.map((question) => (
                <MissedQuestion key={question.id} question={question} passing={quiz.passingPercent} {...(quiz.canEdit ? { onEdit: () => onEdit(question.id) } : {})} />
              ))}
            </ol>
          ) : (
            <Empty icon={ClipboardCheck} title="Nadie ha fallado ninguna">
              Si a todos les sale perfecto, tal vez convenga una pregunta más difícil.
            </Empty>
          )}
          {questions.length > shown.length && !all ? <Button onClick={() => setAll(true)}>Ver las {questions.length} preguntas</Button> : null}
        </Section>
      </Desk>
    </Stack>
  );
}

function MissedQuestion({ question, passing, onEdit }: { question: QuizStats["questions"][number]; passing: number; onEdit?: () => void }) {
  const { prompt, topic, answered, correctPercent, options } = question;
  const wrong = options.filter((option) => !option.correct && option.percent > 0).sort((a, b) => b.percent - a.percent)[0];
  // Más gente con la equivocada que con la buena: lo primero es ver si está bien marcada.
  const odd = wrong !== undefined && wrong.percent > correctPercent;
  return (
    <li className={styles.missed}>
      <strong>{prompt}</strong>
      <Meter
        label="La aciertan"
        value={correctPercent}
        tone="blue"
        marks={[{ at: passing }]}
        detail={[`La contestaron ${plural(answered, "vez", "veces")}`, topic].filter(Boolean).join(" · ")}
      />
      {wrong ? (
        <p>
          El {percentText(wrong.percent)} escogió por error <b>{wrong.label}</b>
        </p>
      ) : null}
      {odd ? (
        <p className={styles.problem}>
          <TriangleAlert aria-hidden />
          Son más que los que aciertan. Revisa que la correcta esté bien marcada.
        </p>
      ) : null}
      <div className={styles.missedEnd}>
        {options.length > 0 ? (
          <details>
            <summary>
              Ver las opciones
              <ChevronDown aria-hidden />
            </summary>
            <ul>
              {options.map((option, index) => (
                <li key={index}>
                  <Meter
                    label={
                      option.correct ? (
                        <span className={styles.right}>
                          <Check aria-label="Correcta" />
                          {option.label}
                        </span>
                      ) : (
                        option.label
                      )
                    }
                    ariaLabel={option.label}
                    value={option.percent}
                    tone={option.correct ? "ok" : "mute"}
                  />
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {onEdit ? (
          <Button size="sm" icon={SquarePen} aria-label={`Corregir la pregunta: ${prompt}`} onClick={onEdit}>
            Corregir
          </Button>
        ) : null}
      </div>
    </li>
  );
}
