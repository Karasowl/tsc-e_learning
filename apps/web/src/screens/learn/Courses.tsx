"use client";

/** Mis cursos: lo pendiente por fecha, luego lo acreditado y al final lo que está detenido y por qué. */
import { BookOpen, CalendarClock, CircleCheck, CirclePause, Clock } from "lucide-react";
import type { CourseCard } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { courseDateText, CourseTile, progressText } from "@/parts/course";
import { Bones, Card, Empty, Grid, IconTile, List, ListItem, Loaded, Page, PageHeader, Pill, Section } from "@/ui";
import { isDone, isOff, useAhead } from "./progress";
import { dots } from "./words";

/** Un examen con el reloj corriendo va antes que cualquier fecha. Lo que no tiene fecha, al final. */
const dateOf = ({ next, dueAt, accreditedUntil }: CourseCard) => (next.kind === "EXAM_OPEN" ? 0 : Date.parse(dueAt ?? accreditedUntil ?? "9999-12-31"));

export default function Courses() {
  const courses = useApi<CourseCard[]>("/me/courses");
  return (
    <Page>
      <PageHeader title="Mis cursos" />
      <Loaded
        of={courses}
        loading={<Bones rows={3} height={150} />}
        empty={(all) =>
          all.length === 0 && (
            <Empty icon={BookOpen} title="Todavía no tienes cursos">
              Aquí van a salir los que te asignen. Te avisamos en cuanto llegue el primero.
            </Empty>
          )
        }
      >
        {(all) => <Groups courses={all} />}
      </Loaded>
    </Page>
  );
}

function Groups({ courses: known }: { courses: CourseCard[] }) {
  const courses = useAhead(known);
  const done = courses.filter(isDone);
  const off = courses.filter(isOff);
  const pending = courses.filter((course) => !isDone(course) && !isOff(course)).sort((a, b) => dateOf(a) - dateOf(b));
  return (
    <>
      {pending.length > 0 ? (
        <Section title="Por hacer" count={pending.length}>
          <Grid min={280}>
            {pending.map((course) => (
              <CourseTile key={course.id} course={course} />
            ))}
          </Grid>
        </Section>
      ) : null}
      {done.length > 0 ? (
        <Section title="Acreditados" count={done.length}>
          <Card flush>
            <List label="Acreditados">
              {done.map((course) => (
                <ListItem
                  key={course.id}
                  start={<IconTile icon={CircleCheck} tone="ok" />}
                  title={course.title}
                  detail={dots(progressText(course), courseDateText(course))}
                  status={course.next.kind === "RENEW" ? <Pill tone="warn" icon={CalendarClock}>Por vencer</Pill> : undefined}
                  href={`/cursos/${course.id}`}
                />
              ))}
            </List>
          </Card>
        </Section>
      ) : null}
      {off.length > 0 ? (
        <Section title="Detenidos" count={off.length} lead={`Por ahora no ${off.length === 1 ? "lo" : "los"} puedes tomar. Lo que llevas hecho no se pierde.`}>
          <Card flush>
            <List label="Detenidos">
              {off.map((course) => (
                <ListItem
                  key={course.id}
                  start={<IconTile icon={course.next.kind === "PAUSED" ? CirclePause : Clock} />}
                  title={course.title}
                  detail={`${course.next.kind === "PAUSED" ? "Está en pausa." : "No está disponible por ahora."} Pregúntale a tu supervisor.`}
                  href={`/cursos/${course.id}`}
                />
              ))}
            </List>
          </Card>
        </Section>
      ) : null}
    </>
  );
}
