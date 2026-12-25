/** La ruta de puestos: en cuál está, cuál sigue y qué cursos le faltan. Puede adelantar uno por su cuenta. */
import type { ReactNode } from "react";
import { ArrowRight, Check, ChevronDown, ChevronRight, CircleCheck } from "lucide-react";
import { api } from "@/lib/api";
import type { CourseCard, Growth } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { plural } from "@/lib/format";
import { Link, navigate } from "@/lib/router";
import { Button, Card, confirmAction, cx, Section, StepsMeter } from "@/ui";
import styles from "./ladders.module.css";

type Step = Growth["path"][number];
type StepCourse = Step["courses"][number];

const courses = (count: number) => plural(count, "curso", "cursos");
const missing = ({ total, done }: Step) => total - done;
/** Lo que le toca ahora: su puesto, mientras le falte algo, y el que sigue. */
const isOpen = (step: Step) => step.state === "NEXT" || (step.state === "CURRENT" && missing(step) > 0);
/** Ni lo ha acreditado ni lo tiene asignado: lo puede empezar por su cuenta. */
const canStart = ({ accredited, assigned }: StepCourse) => !accredited && !assigned;
/** El que conviene empezar primero. Mientras le falte algo de su puesto, lo del siguiente puede esperar. */
export function firstToStart(path: Step[]): StepCourse | undefined {
  const step = path.find((item) => item.state === "CURRENT" && missing(item) > 0) ?? path.find((item) => item.state === "NEXT");
  return step?.courses.find(canStart);
}

/** Primero lo que le falta. Dentro de cada grupo queda el orden que puso TSC. */
const inOrder = (all: StepCourse[]) => [...all.filter(({ accredited }) => !accredited), ...all.filter(({ accredited }) => accredited)];

const WHERE: Record<Step["state"], string | null> = { DONE: null, CURRENT: "Tu puesto", NEXT: "Lo que sigue", LATER: "Más adelante" };

function amountText({ done, total }: Step): string {
  if (total === 0) {
    return "Por ahora no pide cursos";
  }
  if (done === total) {
    return total === 1 ? "Ya tienes su curso" : `Ya tienes sus ${total} cursos`;
  }
  return done === 0 ? `Pide ${courses(total)}` : `Tienes ${done} de ${courses(total)}`;
}

/** Lo que falta para subir, en una frase. */
function summary(path: Step[]): string | null {
  const current = path.find((step) => step.state === "CURRENT");
  const next = path.find((step) => step.state === "NEXT");
  const lacks = (step: Step) => `Te ${missing(step) === 1 ? "falta" : "faltan"} ${courses(missing(step))}`;
  if (current && missing(current) > 0) {
    return `${lacks(current)} de tu puesto.`;
  }
  if (!next) {
    return current ? "Estás en el último puesto de la ruta." : null;
  }
  if (missing(next) > 0) {
    return `${lacks(next)} para ${next.name}.`;
  }
  return next.total > 0 ? `Ya tienes los cursos para ${next.name}.` : null;
}

export function JobPath({ path, calm }: { path: Step[]; /** Arriba ya hay un botón más importante. */ calm: boolean }) {
  const start = useAction((courseId: string) => api.post<CourseCard>("/me/growth/start", { courseId }), {
    onDone: ({ id }) => {
      refresh("/me/");
      void navigate(`/cursos/${id}`);
    }
  });
  const ask = async ({ id, title }: StepCourse, step: Step) => {
    const sure = await confirmAction({
      title: `¿Empezar "${title}"?`,
      body: `Se agrega a tus cursos${step.state === "NEXT" ? ", sin fecha límite," : ""} y cuenta como pendiente hasta que lo acredites.`,
      confirm: "Empezar",
      cancel: "Ahora no"
    });
    if (sure) {
      await start.run(id);
    }
  };
  const first = calm ? undefined : firstToStart(path);
  return (
    <Section title="Tu ruta de puestos" lead={summary(path)}>
      <Card flush>
        <ol className={styles.path}>
          {path.map((step, index) => (
            <StepItem key={step.id} step={step} number={index + 1}>
              {inOrder(step.courses).map((course) => (
                <CourseRow key={course.id} course={course}>
                  {isOpen(step) && canStart(course) ? (
                    <Button size="sm" variant={course === first ? "primary" : "secondary"} iconEnd={ArrowRight} busy={start.busy} onClick={() => void ask(course, step)}>
                      Empezar
                    </Button>
                  ) : null}
                </CourseRow>
              ))}
            </StepItem>
          ))}
        </ol>
      </Card>
      {path.some(({ state }) => state === "NEXT") ? <p className={styles.aside}>Los cursos te preparan para el puesto. El cambio lo decide TSC.</p> : null}
    </Section>
  );
}

function StepItem({ step, number, children }: { step: Step; number: number; children: ReactNode }) {
  const { state, name, description, done, total } = step;
  const head = (
    <span className={styles.stepHead}>
      {WHERE[state] ? <small>{WHERE[state]}</small> : null}
      <h3>{name}</h3>
      <small>{amountText(step)}</small>
    </span>
  );
  return (
    <li className={styles[state.toLowerCase()]} aria-current={state === "CURRENT" ? "step" : undefined}>
      <span className={styles.node} aria-hidden>
        {total > 0 && done === total ? <Check /> : number}
      </span>
      {total === 0 ? (
        <div className={styles.stepBody}>
          {head}
          {description ? <p>{description}</p> : null}
        </div>
      ) : (
        <details open={isOpen(step)}>
          <summary>
            {head}
            <ChevronDown aria-hidden />
          </summary>
          <div className={styles.stepBody}>
            {isOpen(step) ? <StepsMeter done={done} total={total} label={`Cursos de ${name}`} /> : null}
            {description ? <p>{description}</p> : null}
            <ul>{children}</ul>
            {state === "LATER" && step.courses.some(canStart) ? <small>Los puedes empezar cuando sea tu siguiente puesto.</small> : null}
          </div>
        </details>
      )}
    </li>
  );
}

/** Un curso del puesto. El que ya tiene se abre. El que le falta trae su botón. */
function CourseRow({ course: { id, title, accredited, assigned }, children }: { course: StepCourse; children: ReactNode }) {
  const text = (
    <span>
      <strong>{title}</strong>
      {accredited ? (
        <small className={styles.accredited}>
          <CircleCheck aria-hidden />
          Acreditado
        </small>
      ) : assigned ? (
        <small>Ya está en tus cursos</small>
      ) : null}
    </span>
  );
  return (
    <li>
      {accredited || assigned ? (
        <Link href={`/cursos/${id}`}>
          {text}
          <ChevronRight aria-hidden />
        </Link>
      ) : (
        <div>
          {text}
          {children}
        </div>
      )}
    </li>
  );
}
