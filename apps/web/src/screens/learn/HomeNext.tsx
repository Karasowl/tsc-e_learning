"use client";

/** Lo que toca hacer ahora: qué es, por qué urge y un solo botón. */
import { ArrowRight, Hourglass, RotateCcw, TriangleAlert } from "lucide-react";
import type { CourseCard, LearnerHome } from "@/lib/contract";
import { minutesText, plural } from "@/lib/format";
import { courseDateText, CourseCover } from "@/parts/course";
import { Button, cx, StepsMeter } from "@/ui";
import { useAhead } from "./progress";
import { useRenew } from "./useRenew";
import { amountText, sentence } from "./words";
import styles from "./home.module.css";

type Next = NonNullable<LearnerHome["next"]>;

/** El curso del que habla la tarjeta de arriba, para no repetirlo abajo. */
export const courseOf = (next: Next, courses: CourseCard[]) => courses.find((course) => course.next.href === next.href && course.title === next.title);

/** El inicio con lo que se terminó sin señal: sin esto pediría otra vez la clase que ya se hizo. */
export function useHomeAhead(home: LearnerHome): LearnerHome {
  const courses = useAhead(home.courses);
  const { next } = home;
  const known = next && courseOf(next, home.courses);
  const ahead = courses.find((course) => course.id === known?.id);
  if (!next || !ahead || ahead === known) {
    return { ...home, courses };
  }
  const date = ahead.next.kind === "WAIT" ? null : courseDateText(ahead);
  const detail = [date && sentence(date), "Lo que terminaste sin señal está guardado en este teléfono."].filter(Boolean).join(" ");
  return { ...home, courses, next: { ...next, ...ahead.next, detail } };
}

export function HomeNext({ next, courses }: { next: Next; courses: CourseCard[] }) {
  const course = courseOf(next, courses);
  const waits = next.kind === "WAIT" || next.kind === "PAUSED" || (next.kind === "CLOSED" && next.href === `/cursos/${course?.id}`);
  const urgent = next.tone === "WARN" && !waits;
  const Icon = urgent ? TriangleAlert : waits ? Hourglass : null;
  return (
    <article className={styles.next}>
      <div className={cx(styles.nextInside, next.coverUrl && styles.withCover)}>
        {next.coverUrl ? <CourseCover of={{ kind: course?.kind ?? "COURSE", coverUrl: next.coverUrl }} eager className={styles.nextCover} /> : null}
        <div className={styles.nextText}>
          <p className={cx(styles.eyebrow, urgent && styles.urgent)}>
            {Icon ? <Icon aria-hidden /> : null}
            {urgent ? "Esto urge" : waits ? "Por ahora te toca esperar" : "Lo que sigue"}
          </p>
          <h2>{next.title}</h2>
          <p>{waits ? `${next.label}. ${next.detail}` : next.detail}</p>
          {course ? <Steps course={course} /> : null}
          <NextButton next={next} course={course} waits={waits} />
        </div>
      </div>
    </article>
  );
}

/** En qué va. Lo que falta no se repite: ya lo dice el texto de la tarjeta. */
function Steps({ course }: { course: CourseCard }) {
  const { lessonsDone: done, lessonsTotal: total, minutes } = course;
  if (course.next.kind === "RENEW") {
    // Empieza otra vuelta: cuenta lo que pide, no lo que ya había hecho.
    return <small>{amountText({ ...course, status: "EXPIRED" })}</small>;
  }
  const amount = done > 0 ? `${done} de ${plural(total, "clase", "clases")}` : minutes ? `Dura ${minutesText(minutes)}` : null;
  return total > 0 ? (
    <div className={styles.steps}>
      <StepsMeter done={done} total={total} label="Clases terminadas" />
      {amount ? <small>{amount}</small> : null}
    </div>
  ) : null;
}

function NextButton({ next, course, waits }: { next: Next; course: CourseCard | undefined; waits: boolean }) {
  const { renew, busy } = useRenew();
  if (next.kind === "RENEW" && course) {
    return (
      <Button variant="primary" size="lg" wide icon={RotateCcw} busy={busy} onClick={() => void renew(course)}>
        {next.label}
      </Button>
    );
  }
  return waits ? (
    <Button size="lg" wide iconEnd={ArrowRight} href={next.href}>
      Ver el curso
    </Button>
  ) : (
    <Button variant="primary" size="lg" wide iconEnd={ArrowRight} href={next.href}>
      {next.label}
    </Button>
  );
}
