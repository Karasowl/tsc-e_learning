"use client";

/** El examen como lo va a ver el colaborador, una pregunta a la vez. Se puede contestar y no cuenta. */
import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Eye, Play, SquarePen } from "lucide-react";
import type { ExamAnswer, ExamQuestion, QuestionEditor } from "@/lib/contract";
import { plural } from "@/lib/format";
import { QuestionView } from "@/parts/question";
import { Button, Buttons, Card, Empty, Stack } from "@/ui";
import { gapsIn } from "./question-draft";
import { isReady, type Quiz } from "./quiz-words";
import { Desk } from "./QuizSummary";
import styles from "./quiz.module.css";

/** Ni las parejas ni los pasos salen en su orden, porque se contestarían solos. */
const mixed = <T,>(items: T[]) => [...items.slice(Math.ceil(items.length / 2)), ...items.slice(0, Math.ceil(items.length / 2))];

function asSeen({ id, type, prompt, description, imageUrl, points, options }: QuestionEditor): ExamQuestion {
  const written = type === "SHORT_TEXT" || type === "FILL_IN_THE_BLANK";
  return {
    id,
    type,
    prompt,
    description,
    imageUrl,
    points,
    options: written ? [] : (type === "ORDERING" ? mixed(options) : options).map((option) => ({ id: option.id, label: option.label })),
    matchPool: type === "MATCHING" ? mixed(options).flatMap((option) => option.match ?? []) : [],
    gaps: type === "FILL_IN_THE_BLANK" ? gapsIn(prompt) : 0
  };
}

export function QuizPreview({
  quiz,
  start,
  rehearse,
  rehearsing,
  onEdit
}: {
  quiz: Quiz;
  /** Desde qué pregunta. */
  start: string;
  rehearse: () => void;
  rehearsing: boolean;
  onEdit: (id: string) => void;
}) {
  const ready = quiz.questions.filter(isReady);
  const [at, setAt] = useState(() => Math.max(0, ready.findIndex((question) => question.id === start)));
  const [answers, setAnswers] = useState<Record<string, ExamAnswer>>({});
  const card = useRef<HTMLDivElement>(null);
  const move = (next: number) => {
    setAt(next);
    // Una larga deja la página abajo: la que sigue se lee desde el principio.
    requestAnimationFrame(() => {
      if (card.current && card.current.getBoundingClientRect().top < 0) {
        card.current.scrollIntoView({ block: "start" });
      }
    });
  };
  const index = Math.min(at, ready.length - 1);
  const question = ready[index];
  if (!question) {
    return (
      <Empty icon={Eye} title="Todavía no hay qué enseñar">
        Aquí vas a ver el examen como le sale al colaborador, en cuanto haya una pregunta completa.
      </Empty>
    );
  }
  const { questionsPerAttempt, instructions } = quiz;
  const waiting = quiz.questions.length - ready.length;
  return (
    <Desk
      side={
        <Card>
          <Stack gap={3}>
            <Button variant="primary" wide icon={Play} busy={rehearsing} onClick={rehearse}>
              Presentarlo de prueba
            </Button>
            <p className={styles.note}>Con su reloj y su calificación, como le sale a tu gente. No cuenta ni deja constancia.</p>
          </Stack>
        </Card>
      }
    >
      <Stack gap={4}>
        {instructions && index === 0 ? (
          <Card tone="sunken">
            <p className={styles.instructions}>
              <small>Lo que lee antes de empezar</small>
              {instructions}
            </p>
          </Card>
        ) : null}
        <div ref={card} className={styles.seen}>
          <Card roomy>
            <QuestionView
              key={question.id}
              question={asSeen(question)}
              answer={answers[question.id]}
              onChange={(answer) => setAnswers({ ...answers, [question.id]: answer })}
              kicker={`Pregunta ${index + 1} de ${ready.length}`}
            />
          </Card>
        </div>
        <div className={styles.steps}>
          <Button icon={ArrowLeft} disabled={index === 0} onClick={() => move(index - 1)}>
            Anterior
          </Button>
          <Button iconEnd={ArrowRight} disabled={index === ready.length - 1} onClick={() => move(index + 1)}>
            Siguiente
          </Button>
        </div>
        {quiz.canEdit ? (
          <Buttons>
            <Button variant="quiet" icon={SquarePen} onClick={() => onEdit(question.id)}>
              Editar esta pregunta
            </Button>
          </Buttons>
        ) : null}
        {(questionsPerAttempt && questionsPerAttempt < ready.length) || waiting > 0 ? (
          <p className={styles.note}>
            {[
              questionsPerAttempt && questionsPerAttempt < ready.length ? `A cada quien le salen ${questionsPerAttempt} de estas, escogidas al azar.` : null,
              waiting > 0 ? `Aquí no ${waiting === 1 ? "está" : "están"} ${plural(waiting, "pregunta", "preguntas")} a las que les falta algo.` : null
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        ) : null}
      </Stack>
    </Desk>
  );
}
