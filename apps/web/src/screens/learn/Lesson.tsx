"use client";

/**
 * Una clase, sola y sin menús: se ve, se termina y se pasa a la que sigue. Moverse entre clases
 * cambia una por otra en el historial, así que el botón de atrás siempre saca del curso.
 */
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronsUp, CloudOff, Lock } from "lucide-react";
import type { ApiProblem } from "@/lib/api";
import type { CourseDetail, LessonDetail } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { minutesText, numberText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { completeLesson } from "@/lib/outbox";
import { Link, navigate, useParams, useTitle } from "@/lib/router";
import { LessonBody } from "@/parts/lesson";
import { Bones, Button, Dialog, Empty, ErrorState, Problem, toast } from "@/ui";
import { LessonHead } from "./LessonHead";
import { LessonIndex } from "./LessonIndex";
import { afterLesson, coursePath, isAfterAnother, isOff, isStopped, lessonPath, lessonsOf, useCourse, usePreview, withDone } from "./progress";
import { GO_TO_PRIOR } from "./words";
import styles from "./lesson.module.css";

export default function Lesson() {
  const { id, lessonId } = useParams<"id" | "lessonId">();
  const preview = usePreview();
  const course = useCourse(id, { reading: lessonId, preview });
  const lesson = useApi<LessonDetail>(`/lessons/${lessonId}`, preview ? { preview: 1 } : undefined);
  const wide = useMedia("(min-width: 1024px)");
  const { data } = lesson;
  const here = course.data && lessonsOf(course.data).find((item) => item.id === lessonId);
  const title = data?.title ?? here?.title;
  useTitle(title);

  // Manda el curso, que ya cuenta lo que se terminó sin señal. Lo que contesta la clase solo sirve
  // mientras el curso no llega.
  const closed = here ? here.locked : lesson.problem?.code === "LOCKED";
  return (
    <div className={styles.screen}>
      <LessonHead courseId={id} course={course.data} lesson={data} lessonId={lessonId} />
      <div className={styles.body}>
        {wide && course.data ? <LessonIndex course={course.data} current={lessonId} /> : null}
        <article className={styles.article}>
          {closed || !data ? <h1 className={closed ? undefined : "sr-only"}>{title ?? "Clase"}</h1> : null}
          {closed ? (
            <Closed courseId={id} course={course.data} reason={lesson.problem?.message} />
          ) : data ? (
            <Reading
              course={course.data}
              saveCourse={course.set}
              reloadCourse={course.reload}
              lesson={{ ...data, done: here?.done ?? data.done }}
              reload={lesson.reload}
            />
          ) : lesson.problem ? (
            <Missing courseId={id} problem={lesson.problem} retry={lesson.reload} busy={lesson.refreshing} />
          ) : (
            <Bones rows={3} height={120} />
          )}
        </article>
      </div>
    </div>
  );
}

type Ascent = { rank: string; points: number; to: string };

/** El segundo toque de un doble toque no debe terminar la clase que se acaba de abrir. */
const DOUBLE_TAP_MS = 600;

function Reading({
  course,
  saveCourse,
  reloadCourse,
  lesson,
  reload
}: {
  course: CourseDetail | undefined;
  saveCourse: (next: CourseDetail) => void;
  reloadCourse: () => Promise<unknown>;
  lesson: LessonDetail;
  reload: () => Promise<unknown>;
}) {
  const courseId = lesson.course.id;
  const openedAt = useRef(Infinity);
  useEffect(() => {
    openedAt.current = performance.now();
  }, []);
  const tooSoon = () => performance.now() - openedAt.current < DOUBLE_TAP_MS;
  const [ascent, setAscent] = useState<Ascent | null>(null);
  const leave = (to: string) => navigate(to, { replace: true });

  const complete = useAction(
    async () => {
      const result = await completeLesson(lesson.id).catch((error: unknown) => {
        // La pudieron cerrar mientras la leía: el curso dice por qué.
        refresh("/courses/");
        throw error;
      });
      const finished = course && withDone(course, new Set([lesson.id]));
      if (result === "LATER") {
        toast.info("Quedó guardada en este teléfono. Se manda sola.");
        return leave(finished ? afterLesson(finished, lesson.id).href : lesson.next ? lessonPath(courseId, lesson.next.id) : `/cursos/${courseId}`);
      }
      if (finished) {
        saveCourse(finished);
      }
      const { nextLessonId, examId, xpDelta, xpTotal, ascendedTo, courseCompleted } = result;
      const to = nextLessonId ? lessonPath(courseId, nextLessonId) : examId ? `/examen/${examId}` : `/cursos/${courseId}`;
      refresh("/me/");
      if (nextLessonId) {
        refresh("/courses/");
      } else {
        // Cambió más que una clase (el examen, la constancia): que la ficha ya abra al día.
        await reloadCourse();
      }
      if (ascendedTo) {
        setAscent({ rank: ascendedTo, points: xpTotal, to });
        return;
      }
      if (xpDelta > 0) {
        toast.ok(`${courseCompleted ? "Acreditaste el curso" : "Listo"}. Ganaste ${plural(xpDelta, "punto", "puntos")}.`);
      }
      await leave(to);
    },
    { inline: true }
  );

  const next = course
    ? afterLesson(course, lesson.id)
    : lesson.next
      ? { href: lessonPath(courseId, lesson.next.id, lesson.preview), label: "Siguiente" }
      : { href: coursePath(courseId, lesson.preview), label: "Regresar al curso" };
  const eyebrow = [lesson.moduleTitle, lesson.minutes ? minutesText(lesson.minutes) : null].filter(Boolean).join(" · ");

  return (
    <>
      <header className={styles.title}>
        {eyebrow ? <p>{eyebrow}</p> : null}
        <h1>{lesson.title}</h1>
      </header>
      <LessonBody lesson={lesson} onExpired={reload} />
      <footer className={styles.end}>
        <Problem of={complete.problem} />
        {lesson.done || lesson.preview ? (
          <Button
            variant="primary"
            size="lg"
            wide
            iconEnd={ArrowRight}
            href={next.href}
            replace
            onClick={(event) => {
              if (tooSoon()) {
                event.preventDefault();
              }
            }}
          >
            {next.label}
          </Button>
        ) : (
          <Button variant="primary" size="lg" wide iconEnd={ArrowRight} busy={complete.busy} onClick={() => tooSoon() || void complete.run()}>
            Completar y seguir
          </Button>
        )}
        {lesson.previous ? (
          <Link href={lessonPath(courseId, lesson.previous.id, lesson.preview)} replace className={styles.previous}>
            <ChevronLeft aria-hidden />
            Clase anterior
          </Link>
        ) : null}
      </footer>
      {ascent ? <Ascended {...ascent} onContinue={() => void leave(ascent.to)} /> : null}
    </>
  );
}

function Ascended({ rank, points, to, onContinue }: Ascent & { onContinue: () => void }) {
  return (
    <Dialog
      open
      size="small"
      title="Subiste de rango"
      onClose={onContinue}
      footer={
        <Button variant="primary" wide iconEnd={ArrowRight} onClick={onContinue} data-autofocus>
          {to.includes("/clase/") ? "Seguir con la clase" : to.startsWith("/examen/") ? "Ir al examen" : "Regresar al curso"}
        </Button>
      }
    >
      <div className={styles.ascent}>
        <ChevronsUp aria-hidden />
        <p>Ahora eres</p>
        <strong>{rank}</strong>
        <p>Llevas {numberText(points)} puntos. Sigue así.</p>
      </div>
    </Dialog>
  );
}

/** No se abre: qué falta y, si depende de la persona, un botón que lleva justo ahí. */
function Closed({ courseId, course, reason }: { courseId: string; course: CourseDetail | undefined; reason: string | undefined }) {
  const sheet = coursePath(courseId, usePreview());
  const lessons = course ? lessonsOf(course) : [];
  const number = lessons.findIndex((lesson) => !lesson.done && !lesson.locked) + 1;
  const first = lessons[number - 1];
  let text = course?.lockReason ?? reason ?? "En la ficha del curso dice qué te falta.";
  let go: { href: string; label: string } | null = null;
  if (course && first && !isStopped(course)) {
    text = `Primero termina la clase ${number}, "${first.title}".`;
    go = { href: lessonPath(courseId, first.id), label: `Ir a la clase ${number}` };
  } else if (course && isAfterAnother(course) && course.next.href !== sheet) {
    go = { href: course.next.href, label: GO_TO_PRIOR };
  }
  return (
    <Empty
      icon={Lock}
      title={course && isOff(course) ? "Por ahora no se abre" : "Todavía no se abre"}
      action={
        go ? (
          <Button variant="primary" size="lg" iconEnd={ArrowRight} replace href={go.href}>
            {go.label}
          </Button>
        ) : (
          <Button replace href={sheet}>
            Regresar al curso
          </Button>
        )
      }
    >
      {text}
    </Empty>
  );
}

function Missing({ courseId, problem, retry, busy }: { courseId: string; problem: ApiProblem; retry: () => Promise<unknown>; busy: boolean }) {
  const sheet = coursePath(courseId, usePreview());
  return problem.offline ? (
    <Empty
      icon={CloudOff}
      title="Esta clase no está guardada en tu teléfono"
      action={
        <Button replace href={sheet}>
          Regresar al curso
        </Button>
      }
    >
      En cuanto vuelva la señal se abre sola. Lo que ya terminaste está a salvo.
    </Empty>
  ) : (
    <>
      <ErrorState problem={problem} onRetry={() => void retry()} busy={busy} />
      <Button replace href={sheet}>
        Regresar al curso
      </Button>
    </>
  );
}
