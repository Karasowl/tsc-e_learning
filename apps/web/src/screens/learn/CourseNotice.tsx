"use client";

/** Lo que pasa con el curso cuando no basta con tocar el botón. Sale uno solo: el que más importa. */
import type { ReactNode } from "react";
import { Ban, CalendarClock, CalendarX, CirclePause, Clock, CloudOff, Hammer, Lock, MapPin, RotateCcw, Video } from "lucide-react";
import type { CourseDetail, SessionRow } from "@/lib/contract";
import { dateLong, daysUntil, listText, minutesText, percentText } from "@/lib/format";
import { usePendingLessons } from "@/lib/outbox";
import { placeText } from "@/parts/rows";
import { Button, Buttons, Callout, Section, TopicBars } from "@/ui";
import { lessonPath, lessonsOf } from "./progress";
import { sentence, whenText } from "./words";

const ASK = "Lo que llevas hecho no se pierde. Pregúntale a tu supervisor";

export function CourseNotice({ course, session }: { course: CourseDetail; session: SessionRow | undefined }) {
  const unsent = usePendingLessons().some((id) => lessonsOf(course).some((lesson) => lesson.id === id));
  const until = course.accreditedUntil;
  switch (course.next.kind) {
    case "PAUSED":
      return (
        <Callout icon={CirclePause} title="Este curso está en pausa">
          {ASK} cuándo lo puedes retomar.
        </Callout>
      );
    case "CLOSED":
      return course.locked ? <ComesAfter course={course} /> : (
        <Callout icon={Clock} title="Este curso no está disponible por ahora">
          {ASK}.
        </Callout>
      );
    case "WAIT":
      return unsent ? (
        <Callout icon={CloudOff} title="Falta mandar tu avance">
          Terminaste las clases sin señal. En cuanto vuelva se manda solo y se abre lo que sigue.
        </Callout>
      ) : (
        <Waiting course={course} session={session} />
      );
    case "DONE":
      return <Accredited course={course} />;
    case "RENEW":
      return course.status === "EXPIRED" ? (
        <Callout tone="bad" icon={RotateCcw} title={`Tu acreditación venció${until ? ` el ${dateLong(until)}` : ""}`}>
          Vuelve a tomar el curso para estar al día.
        </Callout>
      ) : (
        <Callout tone="warn" icon={CalendarClock} title={`Tu acreditación vence el ${until ? dateLong(until) : "día que dice tu constancia"}`} action={<Certificate course={course} />}>
          Renuévala con tiempo. Mientras tanto sigue valiendo.
        </Callout>
      );
    default:
      break;
  }
  if (course.overdue && course.dueAt) {
    return (
      <Callout tone="bad" icon={CalendarX} title={`Tu plazo terminó el ${dateLong(course.dueAt)}`}>
        Todavía puedes acabar el curso. Hazlo cuanto antes.
      </Callout>
    );
  }
  // La está renovando: lo que ya había acreditado sigue contando hasta su fecha.
  return until ? (
    daysUntil(until) >= 0 ? (
      <Callout icon={RotateCcw} title={`Sigues acreditado hasta el ${dateLong(until)}`}>
        Termina esta vuelta antes de ese día para no perder tu acreditación.
      </Callout>
    ) : (
      <Callout tone="bad" icon={RotateCcw} title={`Tu acreditación venció el ${dateLong(until)}`}>
        Termina esta vuelta para volver a estar al día.
      </Callout>
    )
  ) : null;
}

/** Pide otro curso antes. El botón rojo lleva a ese curso, si lo tiene en su lista. */
function ComesAfter({ course }: { course: CourseDetail }) {
  const missing = course.prerequisites.filter((item) => !item.done).map((item) => `"${item.title}"`);
  const mine = course.next.href !== `/cursos/${course.id}`;
  return (
    <Callout icon={Lock} title="Este curso se abre después de otro">
      Primero acredita {listText(missing, missing.length)}.
      {mine ? null : ` Pídele a tu supervisor que te ${missing.length > 1 ? "los" : "lo"} asigne.`}
    </Callout>
  );
}

/** Ya hizo su parte y depende de alguien más: qué va a pasar, cuándo y con quién. */
function Waiting({ course, session }: { course: CourseDetail; session: SessionRow | undefined }) {
  const { reinforcement } = course;
  const review = <Review course={course} />;
  if (reinforcement) {
    const { assigneeName: name, scheduledFor: date, topics } = reinforcement;
    const passing = course.examList.find((exam) => exam.state === "REINFORCEMENT")?.passingPercent ?? 80;
    const weak = topics.filter((topic) => topic.percent < passing);
    const who = name ?? "Tu supervisor";
    return (
      <>
        <Callout tone="warn" icon={Hammer} title="Vas a reforzar lo que faltó" action={review}>
          {sentence(date ? `${who} lo va a ver contigo ${whenText(date)}` : `${who} te va a buscar para verlo contigo`)} Después se abre otro intento de tu examen.
        </Callout>
        {weak.length > 0 ? (
          <Section title={weak.length === 1 ? "El tema que vas a reforzar" : "Los temas que vas a reforzar"}>
            <TopicBars topics={weak} passing={passing} />
          </Section>
        ) : null}
      </>
    );
  }
  if (course.requiresSession && !course.trainedAt) {
    const after = course.examList.length > 0 ? "Después se abre tu examen." : "Con eso acreditas el curso.";
    return session ? (
      <Callout
        icon={MapPin}
        title={`Tu capacitación en sitio es ${whenText(session.startsAt)}`}
        action={
          session.meetingUrl ? (
            <Buttons>
              <Button icon={Video} href={session.meetingUrl} target="_blank">
                Entrar a la videollamada
              </Button>
              {review}
            </Buttons>
          ) : (
            review
          )
        }
      >
        {[
          placeText(session) ? `Lugar: ${sentence(placeText(session)!)}` : null,
          session.instructor ? sentence(`La da ${session.instructor.name}`) : null,
          session.durationMin ? sentence(`Dura ${minutesText(session.durationMin)}`) : null,
          after
        ]
          .filter(Boolean)
          .join(" ")}
      </Callout>
    ) : (
      <Callout icon={MapPin} title="Te falta la capacitación en sitio" action={review}>
        Tu supervisor te va a decir cuándo es. {after}
      </Callout>
    );
  }
  const stuck = course.examList.find((exam) => exam.state !== "PASSED");
  return stuck ? (
    <Callout icon={stuck.state === "NO_ATTEMPTS" ? Ban : Clock} title={stuck.state === "NO_ATTEMPTS" ? "Necesitas otro intento" : "El examen todavía no está listo"} action={review}>
      {stuck.stateText}
    </Callout>
  ) : (
    <Callout title="Aquí ya no te falta nada">Si tienes dudas, pregúntale a tu supervisor.</Callout>
  );
}

function Accredited({ course }: { course: CourseDetail }) {
  const { scorePercent, accreditedUntil, certificateId, certificateEnabled } = course;
  return (
    <Callout tone="ok" title="Ya acreditaste este curso" action={certificateId ? null : <Review course={course} />}>
      {[
        scorePercent === null ? null : `Sacaste ${percentText(scorePercent)}.`,
        accreditedUntil ? `Vale hasta el ${dateLong(accreditedUntil)}.` : "Lo que acreditaste no caduca.",
        certificateEnabled && !certificateId ? "Si necesitas tu constancia, pídesela a tu supervisor." : null
      ]
        .filter(Boolean)
        .join(" ")}
    </Callout>
  );
}

const Certificate = ({ course }: { course: CourseDetail }): ReactNode =>
  course.certificateId ? <Button href={`/constancias/${course.certificateId}`}>Ver mi constancia</Button> : null;

/** Mientras espera, lo que sí puede hacer. */
function Review({ course }: { course: CourseDetail }): ReactNode {
  const first = lessonsOf(course).find((lesson) => !lesson.locked);
  return first ? <Button href={lessonPath(course.id, first.id)}>Repasar las clases</Button> : null;
}
