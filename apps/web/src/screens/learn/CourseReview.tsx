"use client";

/** Qué le pareció el curso. Un toque basta, y ninguna estrella viene marcada. */
import { Star } from "lucide-react";
import { api } from "@/lib/api";
import type { CourseDetail } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { Card, cx, Section } from "@/ui";
import styles from "./course.module.css";

const WORDS = ["Muy malo", "Malo", "Regular", "Bueno", "Muy bueno"];

export function CourseReview({ course, save }: { course: CourseDetail; save: (course: CourseDetail) => void }) {
  const send = useAction((rating: number) => api.post<CourseDetail>(`/courses/${course.id}/review`, { rating }), { onDone: save });
  const mine = course.review.mine?.rating ?? 0;
  return (
    <Section title="¿Qué te pareció el curso?">
      <Card>
        <div className={styles.review}>
          <div role="group" aria-label="Tu opinión, de 1 a 5 estrellas" className={styles.stars}>
            {WORDS.map((word, index) => (
              <button
                key={word}
                type="button"
                aria-label={`${index + 1} de 5, ${word.toLowerCase()}`}
                aria-pressed={mine === index + 1}
                className={cx(index < mine && styles.lit)}
                disabled={send.busy}
                onClick={() => void send.run(index + 1)}
              >
                <Star aria-hidden />
              </button>
            ))}
          </div>
          <p role="status">{mine > 0 ? `${WORDS[mine - 1]}. Gracias por tu opinión.` : "Toca las estrellas que le das."}</p>
        </div>
      </Card>
    </Section>
  );
}
