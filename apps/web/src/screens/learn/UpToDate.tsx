"use client";

/** Ya terminó todo: se le reconoce y, si quiere, puede adelantar algo del puesto que sigue. */
import { ArrowRight, Award, CircleCheck, TrendingUp } from "lucide-react";
import { api } from "@/lib/api";
import type { CourseCard, Growth, LearnerHome } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { plural } from "@/lib/format";
import { navigate } from "@/lib/router";
import { Button, Buttons, Card, confirmAction, IconTile } from "@/ui";
import styles from "./home.module.css";

type Next = NonNullable<LearnerHome["next"]>;

/** Ni lo ha acreditado ni lo tiene asignado: lo puede empezar por su cuenta. */
const canStart = ({ accredited, assigned }: Growth["path"][number]["courses"][number]) => !accredited && !assigned;

export function UpToDate({ next }: { next: Next }) {
  const growth = useApi<Growth>("/me/growth");
  const step = growth.data?.path.find(({ state, courses }) => (state === "CURRENT" || state === "NEXT") && courses.some(canStart));
  const course = step?.courses.find(canStart);
  const left = step?.courses.filter((item) => !item.accredited).length ?? 0;

  const start = useAction((courseId: string) => api.post<CourseCard>("/me/growth/start", { courseId }), {
    onDone: ({ id }) => {
      refresh("/me/");
      void navigate(`/cursos/${id}`);
    }
  });
  const ask = async (id: string, title: string) => {
    const sure = await confirmAction({
      title: `¿Empezar "${title}"?`,
      body: "Se agrega a tus cursos y cuenta como pendiente hasta que lo acredites.",
      confirm: "Empezar",
      cancel: "Ahora no"
    });
    if (sure) {
      await start.run(id);
    }
  };

  return (
    <>
      <Card roomy>
        <div className={styles.done}>
          <CircleCheck aria-hidden />
          <h2>{next.title}</h2>
          <p>{next.detail}</p>
          <Button {...(course ? {} : { variant: "primary" as const, size: "lg" as const })} icon={Award} href={next.href}>
            {next.label}
          </Button>
        </div>
      </Card>
      {step && course ? (
        <Card>
          <div className={styles.grow}>
            <div>
              <IconTile icon={TrendingUp} tone="red" />
              <div>
                <p className={styles.eyebrow}>{step.state === "NEXT" ? `Para crecer a ${step.name}` : `Para completar tu puesto de ${step.name}`}</p>
                <h2>{course.title}</h2>
                <p>
                  {left === 1
                    ? "Es el único curso que te falta para ese puesto."
                    : `Te faltan ${plural(left, "curso", "cursos")} para ese puesto. Puedes empezar por este.`}
                </p>
              </div>
            </div>
            <Buttons stack>
              <Button variant="primary" size="lg" iconEnd={ArrowRight} busy={start.busy} onClick={() => void ask(course.id, course.title)}>
                Empezar este curso
              </Button>
              <Button size="lg" href="/crecimiento">
                Ver todo lo que pide
              </Button>
            </Buttons>
          </div>
        </Card>
      ) : null}
    </>
  );
}
