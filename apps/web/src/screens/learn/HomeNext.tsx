"use client";

/** Lo que toca hacer ahora: qué es, por qué urge y un solo botón. */
import { ArrowRight, Hourglass, RotateCcw, TriangleAlert } from "lucide-react";
import type { CourseCard, LearnerHome } from "@/lib/contract";
import { plural } from "@/lib/format";
import { usePendingLessons } from "@/lib/outbox";
import { navigate } from "@/lib/router";
import { CourseCover, progressText } from "@/parts/course";
import { Button, cx, StepsMeter } from "@/ui";
import { useRenew } from "./useRenew";
import styles from "./home.module.css";

type Next = NonNullable<LearnerHome["next"]>;

/** El curso del que habla la tarjeta de arriba, para no repetirlo abajo. */
export const courseOf = (next: Next, courses: CourseCard[]) => courses.find((course) => course.next.href === next.href && course.title === next.title);

export function HomeNext({ next, courses }: { next: Next; courses: CourseCard[] }) {
  const course = courseOf(next, courses);
  const waits = next.kind === "WAIT" || next.kind === "PAUSED" || (next.kind === "CLOSED" && next.href === `/cursos/${course?.id}`);
  const urgent = next.tone === "WARN" && !waits;
  const Icon = urgent ? TriangleAlert : waits ? Hourglass : null;
  return (
    <article className={styles.next}>
      <div className={styles.nextInside}>
        <CourseCover of={{ kind: course?.kind ?? "COURSE", coverUrl: next.coverUrl }} eager className={styles.nextCover ?? ""} />
        <div className={styles.nextText}>
          <p className={cx(styles.eyebrow, urgent && styles.urgent)}>
            {Icon ? <Icon aria-hidden /> : null}
            {urgent ? "Esto urge" : waits ? "Por ahora te toca esperar" : "Lo que sigue"}
          </p>
          <h2>{next.title}</h2>
          <p>{waits ? `${next.label}. ${next.detail}` : next.detail}</p>
          {course && course.lessonsTotal > 0 ? (
            <div className={styles.steps}>
              <StepsMeter done={course.lessonsDone} total={course.lessonsTotal} tone={course.status === "EXPIRED" ? "mute" : "red"} label="Clases terminadas" />
              {/* Lo que falta ya lo dice el texto de arriba. */}
              <small>{course.lessonsDone > 0 ? `${course.lessonsDone} de ${plural(course.lessonsTotal, "clase", "clases")}` : progressText(course)}</small>
            </div>
          ) : null}
          <NextButton next={next} course={course} waits={waits} />
        </div>
      </div>
    </article>
  );
}

function NextButton({ next, course, waits }: { next: Next; course: CourseCard | undefined; waits: boolean }) {
  const { renew, busy } = useRenew(({ id }) => void navigate(`/cursos/${id}`));
  const unsent = usePendingLessons();
  if (next.kind === "RENEW" && course) {
    return (
      <Button variant="primary" size="lg" wide icon={RotateCcw} busy={busy} onClick={() => void renew(course)}>
        {next.label}
      </Button>
    );
  }
  if (waits) {
    return (
      <Button size="lg" wide iconEnd={ArrowRight} href={next.href}>
        Ver el curso
      </Button>
    );
  }
  // Esa clase ya la terminó sin señal y falta mandarla. La ficha del curso sí sabe cuál sigue.
  const finished = course && unsent.some((id) => next.href.endsWith(`/clase/${id}`));
  return (
    <Button variant="primary" size="lg" wide iconEnd={ArrowRight} href={finished ? `/cursos/${course.id}` : next.href}>
      {finished ? "Seguir el curso" : next.label}
    </Button>
  );
}
