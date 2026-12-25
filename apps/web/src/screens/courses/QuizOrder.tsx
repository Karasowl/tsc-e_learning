"use client";

/** Acomodar las preguntas con flechas. Nada se guarda hasta que se dice. */
import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/data";
import { useDirtyGuard } from "@/lib/form";
import { Button, IconButton, Problem, Section, toast } from "@/ui";
import { useCursor } from "./QuestionText";
import type { Quiz } from "./quiz-words";
import styles from "./quiz.module.css";

export function QuizOrder({ quiz, onDone, onClose }: { quiz: Quiz; onDone: (quiz: Quiz) => void; onClose: () => void }) {
  const [questions, setQuestions] = useState(quiz.questions);
  const { box, go } = useCursor<HTMLOListElement>();
  const moved = questions.some((question, index) => question.id !== quiz.questions[index]?.id);
  useDirtyGuard(moved);
  const save = useAction(() => api.put<Quiz>(`/admin/quizzes/${quiz.id}/order`, { questionIds: questions.map((question) => question.id) }), {
    inline: true,
    onDone: (next) => {
      toast.ok("Orden guardado");
      onDone(next);
    }
  });
  const move = (index: number, step: number) => {
    const next = [...questions];
    const [question] = next.splice(index, 1);
    if (question) {
      const to = index + step;
      next.splice(to, 0, question);
      setQuestions(next);
      // En la orilla esa flecha se apaga: el cursor pasa a la otra.
      const edge = to === 0 || to === next.length - 1;
      requestAnimationFrame(() => go(`${(step < 0) !== edge ? "subir" : "bajar"}-${question.id}`));
    }
  };
  return (
    <Section
      title="Ordenar preguntas"
      lead={quiz.shuffle ? "Este examen sale revuelto. El orden solo lo ven quienes lo arman." : "Así van a salir en el examen."}
    >
      <ol ref={box} className={styles.list}>
        {questions.map(({ id, prompt }, index) => (
          <li key={id} className={styles.sort}>
            <span className={styles.number}>{index + 1}</span>
            <span className={styles.short}>{prompt || "Falta escribir la pregunta"}</span>
            <IconButton boxed icon={ArrowUp} name={`subir-${id}`} label={`Subir la pregunta ${index + 1}`} disabled={index === 0} onClick={() => move(index, -1)} />
            <IconButton
              boxed
              icon={ArrowDown}
              name={`bajar-${id}`}
              label={`Bajar la pregunta ${index + 1}`}
              disabled={index === questions.length - 1}
              onClick={() => move(index, 1)}
            />
          </li>
        ))}
      </ol>
      <div className={styles.dock} data-pinned>
        <Problem of={save.problem} />
        <div className={styles.pairOf}>
          <Button onClick={onClose} disabled={save.busy}>
            Cancelar
          </Button>
          <Button variant="primary" busy={save.busy} disabled={!moved} onClick={() => void save.run()}>
            Guardar orden
          </Button>
        </div>
      </div>
    </Section>
  );
}
