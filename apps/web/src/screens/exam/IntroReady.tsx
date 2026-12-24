"use client";

/** Lo que hay que saber antes de empezar, y el botón que abre el intento y echa a andar el reloj. */
import {
  ArrowRight,
  BatteryCharging,
  Coffee,
  Eye,
  Hammer,
  ListChecks,
  RotateCcw,
  Signal,
  Target,
  Timer,
  Undo2,
  type LucideIcon
} from "lucide-react";
import { api } from "@/lib/api";
import type { ExamAttempt, ExamIntro } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { minutesText, numberText, percentText, plural } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { navigate } from "@/lib/router";
import { useMe } from "@/lib/session";
import { logOut } from "@/shell/account";
import { Button, Callout, Card, Page, PageHeader, PersonLine, Pill, Problem, Row, Section, Split, Stack, Stat, Stats } from "@/ui";
import { useHere } from "../account/here";
import styles from "./intro.module.css";
import { startSheet } from "./sheet";

export function Ready({ exam, reload }: { exam: ExamIntro; reload: () => Promise<unknown> }) {
  const me = useMe();
  const wide = useMedia("(min-width: 1024px)");
  const { id, course, preview, instructions, topics, attemptsUsed, bestScore, lastAttemptId } = exam;
  const start = useAction(
    async () => {
      try {
        const attempt = await api.post<ExamAttempt>("/quizzes/attempts", { quizId: id, ...(preview ? { preview } : {}) });
        startSheet(me.id, attempt);
      } catch (error) {
        // Pudo abrirse y perderse la respuesta, o cerrarse mientras leía: que se vea en qué va.
        void reload();
        throw error;
      }
      await navigate(`/examen/${id}/presentar`, { replace: true });
      // Si se sale enseguida, el curso y esta pantalla tienen que decir que ya lo empezó.
      refresh("/me/", "/courses/", `/quizzes/${id}/`);
    },
    { inline: true }
  );

  const begin = (
    <Stack gap={3}>
      <Problem of={start.problem} />
      <Button variant="primary" size="lg" wide iconEnd={ArrowRight} busy={start.busy} onClick={() => void start.run()}>
        Comenzar
      </Button>
    </Stack>
  );
  const main = (
    <Stack gap={6}>
      <Numbers exam={exam} />
      {attemptsUsed > 0 ? (
        <Row between>
          <span>
            Ya lo presentaste {plural(attemptsUsed, "vez", "veces")}
            {bestScore === null ? "." : ` y lo más alto que sacaste es ${percentText(bestScore)}.`}
          </span>
          {lastAttemptId ? (
            <Button size="sm" href={`/resultado/${lastAttemptId}`}>
              Ver mi último resultado
            </Button>
          ) : null}
        </Row>
      ) : null}
      <Callout icon={Hammer} title={`Si no llegas al ${percentText(exam.passingPercent)}`}>
        {afterFailing(exam)}
      </Callout>
      {topics.length > 0 ? (
        <Section title="Los temas que vienen">
          <Row gap={2}>
            {topics.map((topic) => (
              <Pill key={topic} tone="neutral">
                {topic}
              </Pill>
            ))}
          </Row>
        </Section>
      ) : null}
      {instructions ? (
        <Section title="Indicaciones">
          <p className={styles.instructions}>{instructions}</p>
        </Section>
      ) : null}
      <Tips />
    </Stack>
  );
  const header = (
    <PageHeader
      title={preview ? "Prueba el examen" : "¿Estás listo para el examen?"}
      back={{ href: preview ? `/gestion/examenes/${id}` : `/cursos/${course.id}`, label: "Regresar" }}
      lead={`Examen de ${course.title}`}
    />
  );
  const who = preview ? (
    <Callout icon={Eye} title="Vista previa">
      Así lo ve un colaborador. Este intento no cuenta ni deja constancia.
    </Callout>
  ) : (
    <Who exam={exam} />
  );
  return (
    <Page>
      {header}
      {wide ? (
        <Split
          sticky
          width={300}
          side={
            <Stack gap={5}>
              {who}
              {begin}
              {exam.minutes ? <p className={styles.note}>El reloj empieza a correr al tocarlo.</p> : null}
            </Stack>
          }
        >
          {main}
        </Split>
      ) : (
        <>
          {who}
          {main}
          <div className={styles.bar} data-pinned>
            {begin}
          </div>
        </>
      )}
    </Page>
  );
}

/** Hay teléfonos que usan varios: que nadie presente a nombre de otro. */
const Who = ({ exam: { person } }: { exam: ExamIntro }) => (
  <Card>
    <Stack gap={2}>
      <Row between tight>
        <span className={styles.label}>Lo va a presentar</span>
        <Button variant="quiet" size="sm" className={styles.notMe ?? ""} onClick={() => void logOut()}>
          No soy yo
        </Button>
      </Row>
      <PersonLine person={person} size={56} detail={[person.employeeCode, person.jobTitle].filter(Boolean).join(" · ")} />
    </Stack>
  </Card>
);

function Numbers({ exam: { questions, minutes, passingPercent, attemptsLeft, lockOnFail, preview } }: { exam: ExamIntro }) {
  return (
    <Stats>
      <Stat icon={ListChecks} label="Preguntas" value={numberText(questions)} />
      <Stat icon={Timer} label="Tiempo" value={minutes ? minutesText(minutes) : "Sin límite"} hint={minutes ? "Corre al tocar Comenzar" : null} />
      <Stat icon={Target} label="Para aprobar" value={percentText(passingPercent)} hint="Como mínimo" />
      {preview ? null : (
        <Stat
          icon={RotateCcw}
          label="Intentos"
          value={attemptsLeft === null ? "Sin límite" : numberText(attemptsLeft)}
          hint={attemptsLeft === null ? null : lockOnFail ? "Antes de un refuerzo" : attemptsLeft === 1 ? "Es el último" : "Te quedan"}
        />
      )}
    </Stats>
  );
}

function afterFailing({ lockOnFail, attemptsLeft }: ExamIntro): string {
  if (lockOnFail) {
    return "El examen se cierra y alguien de TSC te ayuda a reforzar lo que falló. Después lo vuelves a presentar.";
  }
  if (attemptsLeft === null) {
    return "Lo puedes volver a presentar las veces que necesites.";
  }
  return attemptsLeft > 1
    ? `Lo puedes volver a presentar. Después de este te ${attemptsLeft === 2 ? "queda" : "quedan"} ${plural(attemptsLeft - 1, "intento", "intentos")}.`
    : "Este es tu último intento. Después, tu supervisor te puede abrir otro.";
}

function Tips() {
  const here = useHere();
  const tips: Array<[LucideIcon, string]> = [
    [Undo2, "Puedes saltarte una pregunta y regresar a ella después."],
    [Signal, `Busca un lugar con señal. Si se va, tus respuestas se quedan guardadas en ${here}.`],
    [BatteryCharging, "Revisa que tengas pila suficiente para todo el examen."],
    [Coffee, "Escoge un lugar tranquilo, donde nadie te interrumpa."],
    [Eye, "TSC ve cuántas veces sales del examen."]
  ];
  return (
    <Section title="Antes de empezar">
      <ul className={styles.tips}>
        {tips.map(([Icon, text]) => (
          <li key={text}>
            <Icon aria-hidden />
            {text}
          </li>
        ))}
      </ul>
    </Section>
  );
}
