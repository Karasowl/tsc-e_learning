"use client";

/**
 * La ventana para asignar cursos a personas sueltas, a servicios completos o a toda la empresa.
 *
 *   {assigning ? <AssignDialog onClose={() => setAssigning(false)} /> : null}
 */
import { useState } from "react";
import { api } from "@/lib/api";
import type { AssignInput, AssignReach, AssignResult, CourseOption, CourseRef, IsoDate, PersonOption, PersonRef, ServiceRef } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { plural } from "@/lib/format";
import { can, isAdmin, useMe } from "@/lib/session";
import {
  Button,
  Callout,
  Check,
  confirmAction,
  CoursePicker,
  DateField,
  Dialog,
  PeoplePicker,
  Problem,
  Segments,
  ServicePicker,
  Soft,
  Stack
} from "@/ui";
import styles from "./assignments.module.css";

/** Todo lo que cambia cuando se mueve una asignación. */
export const refreshAssignments = () =>
  refresh("/assignments", "/reports/training", "/people", "/services", "/admin/courses", "/dashboard", "/me/");

type To = "PEOPLE" | "SERVICES" | "EVERYONE";
type Due = "COURSE" | "DATE" | "NONE";
/** Al escogerlo de la lista, el curso ya trae su plazo. */
type Chosen = CourseRef & Partial<Pick<CourseOption, "dueDays" | "requiresSession">>;

/** Más personas sueltas que estas no caben en la pregunta: se dice cuántas se escogieron. */
const COUNTABLE = 200;
const ids = (items: ReadonlyArray<{ id: string }>) => items.map((item) => item.id).join(",");

/** "Le llega a 14 de 18 personas. Las otras 4 ya lo tienen y se quedan como están." */
function reachText({ people, receive }: AssignReach, courses: number, trained: boolean): string {
  const [have, them] = [people - receive, courses === 1 ? "lo" : "los"];
  const same = trained ? "solo se les registra la capacitación" : "se quedan como están";
  if (people === 0) {
    return "Ahí no trabaja nadie todavía.";
  }
  if (have === 0) {
    return `Le llega a ${plural(people, "persona", "personas")}.`;
  }
  if (receive === 0) {
    return people === 1 ? `Esa persona ya ${them} tiene.` : `Las ${people} personas ya ${them} tienen: ${same}.`;
  }
  return `Le llega a ${receive} de ${people} personas. ${have === 1 ? `La otra ya ${them} tiene.` : `Las otras ${have} ya ${them} tienen: ${same}.`}`;
}

/** Cuál es "la del curso". Null si no se sabe. */
function ownDeadline(courses: Chosen[], trained: boolean): string | null {
  const [first] = courses;
  if (!first || courses.length > 1) {
    return first ? "Cada curso usa su propio plazo." : null;
  }
  if (first.dueDays === undefined) {
    return null;
  }
  const from = trained || !first.requiresSession ? "" : " desde que tome la capacitación en sitio";
  return first.dueDays === null ? "Este curso no tiene fecha límite." : `${plural(first.dueDays, "día", "días")}${from} para acreditarlo.`;
}

export function AssignDialog({
  courses: fixedCourses,
  people: fixedPeople,
  service,
  onClose,
  onDone
}: {
  /** Ya se sabe qué curso: se abrió desde él. */
  courses?: CourseRef[];
  /** Ya se sabe a quién: se abrió desde su expediente. */
  people?: Array<Pick<PersonRef, "id" | "name">>;
  /** Se abrió desde un servicio: sale escogido. */
  service?: ServiceRef;
  onClose: () => void;
  onDone?: (result: AssignResult) => void;
}) {
  const me = useMe();
  const [courses, setCourses] = useState<Chosen[]>(fixedCourses ?? []);
  const [to, setTo] = useState<To>(service && !fixedPeople ? "SERVICES" : "PEOPLE");
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [services, setServices] = useState<ServiceRef[]>(service ? [service] : []);
  const [due, setDue] = useState<Due>("COURSE");
  const [dueAt, setDueAt] = useState<IsoDate | null>(null);
  const [trained, setTrained] = useState(false);
  const [now] = useState(() => new Date().toISOString());
  const [trainedAt, setTrainedAt] = useState<IsoDate | null>(now);
  const [errors, setErrors] = useState<Record<string, string>>({});

  /** Al corregir un campo se va su aviso. */
  const fix =
    <T,>(field: string, set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setErrors((now) => ({ ...now, [field]: "" }));
    };

  const chosen = fixedPeople ?? people;
  const countable = courses.length > 0 && (to === "PEOPLE" ? chosen.length > 0 && chosen.length <= COUNTABLE : to === "EVERYONE" || services.length > 0);
  // Sin dejar a la vista la cuenta anterior: sería la de otra selección.
  const reach = useApi<AssignReach>(countable ? "/assignments/reach" : null, {
    courseIds: ids(courses),
    ...(to === "PEOPLE" ? { userIds: ids(chosen) } : to === "SERVICES" ? { serviceIds: ids(services) } : { everyone: true })
  });
  const receive = (countable ? reach.data?.receive : undefined) ?? (to === "PEOPLE" ? chosen.length : 0);

  const assign = useAction((input: AssignInput) => api.post<AssignResult>("/assignments", input), {
    inline: true,
    ok: (result) => result.message,
    onDone: (result) => {
      refreshAssignments();
      onDone?.(result);
      onClose();
    }
  });

  const submit = async () => {
    const wrong: Record<string, string> = {
      ...(courses.length === 0 ? { courses: "Escoge por lo menos un curso." } : {}),
      ...(to === "PEOPLE" && chosen.length === 0 ? { people: "Escoge a quién se le asigna." } : {}),
      ...(to === "SERVICES" && services.length === 0 ? { services: "Escoge por lo menos un servicio." } : {}),
      ...(due === "DATE" && !dueAt ? { dueAt: "Escoge la fecha." } : {}),
      ...(trained && !trainedAt ? { trainedAt: "Escoge qué día la tomaron." } : {})
    };
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) {
      return;
    }
    const what = courses.length === 1 ? (courses[0]?.title ?? "") : `${courses.length} cursos`;
    if (
      to === "EVERYONE" &&
      !(await confirmAction({
        title: `¿Asignar ${what} a toda la empresa?`,
        body: `${reach.data ? reachText(reach.data, courses.length, trained) : "Le llega a cada colaborador activo."} Cada quien recibe su aviso.`,
        confirm: receive > 0 ? `Asignar a ${plural(receive, "persona", "personas")}` : "Asignar"
      }))
    ) {
      return;
    }
    await assign.run({
      courseIds: courses.map((course) => course.id),
      ...(to === "PEOPLE" ? { userIds: chosen.map((person) => person.id) } : to === "SERVICES" ? { serviceIds: services.map((item) => item.id) } : { everyone: true }),
      ...(due === "NONE" ? { dueDays: null } : {}),
      ...(due === "DATE" && dueAt ? { dueAt } : {}),
      ...(trained && trainedAt ? { trainedAt } : {})
    });
  };

  const own = ownDeadline(courses, trained);
  const dirty = people.length > 0 || (!fixedCourses && courses.length > 0) || (!service && services.length > 0);
  return (
    <Dialog
      open
      title={fixedPeople?.length === 1 ? `Asignar cursos a ${fixedPeople[0]?.name}` : fixedCourses?.length === 1 ? `Asignar ${fixedCourses[0]?.title}` : "Asignar cursos"}
      {...(fixedPeople && fixedPeople.length > 1 ? { lead: `A ${plural(fixedPeople.length, "persona escogida", "personas escogidas")}.` } : {})}
      onClose={onClose}
      dirty={dirty}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={assign.busy}>
            {receive > 0 ? `Asignar a ${plural(receive, "persona", "personas")}` : "Asignar"}
          </Button>
        </>
      }
    >
      <Stack gap={6}>
        {fixedCourses ? null : <CoursePicker give label="¿Qué cursos?" value={courses} onChange={fix("courses", setCourses)} error={errors.courses} />}
        <Stack gap={3}>
          {fixedPeople ? null : (
            <>
              <Segments
                label="¿A quién?"
                value={to}
                onChange={setTo}
                items={[
                  { key: "PEOPLE", label: "Personas" },
                  { key: "SERVICES", label: "Servicios" },
                  ...(isAdmin(me) ? [{ key: "EVERYONE" as const, label: "Toda la empresa" }] : [])
                ]}
              />
              {to === "PEOPLE" ? (
                <PeoplePicker
                  label="¿A quiénes?"
                  value={people}
                  onChange={fix("people", setPeople)}
                  error={errors.people}
                  query={fixedCourses?.length === 1 ? { courseId: fixedCourses[0]?.id, exclude: "enrolled" } : {}}
                  {...(fixedCourses?.length === 1 ? { hint: "Quienes ya lo tienen no salen en la lista." } : {})}
                />
              ) : to === "SERVICES" ? (
                <ServicePicker
                  label="¿A qué servicios?"
                  value={services}
                  onChange={fix("services", setServices)}
                  error={errors.services || assign.fields.serviceIds}
                  hint="Le llega a quienes trabajan hoy ahí."
                />
              ) : null}
            </>
          )}
          {countable && !reach.problem ? (
            <div role="status">
              <Callout>{reach.data ? reachText(reach.data, courses.length, trained) : "Contando a cuántas personas les llega…"}</Callout>
            </div>
          ) : to === "EVERYONE" && !reach.problem ? (
            <Callout>Le llega a cada colaborador activo. Escoge el curso para saber a cuántos.</Callout>
          ) : null}
          <Problem of={countable ? reach.problem : null} />
        </Stack>
        <Stack gap={3}>
          <strong className={styles.label}>Fecha límite</strong>
          <Segments
            label="Fecha límite"
            value={due}
            onChange={setDue}
            items={[
              { key: "COURSE", label: "La del curso" },
              { key: "DATE", label: "Escoger" },
              { key: "NONE", label: "Sin límite" }
            ]}
          />
          {due === "COURSE" && own ? <Soft small>{own}</Soft> : null}
          {due === "DATE" ? <DateField label="Tienen hasta el" value={dueAt} onChange={fix("dueAt", setDueAt)} edge="end" min={now} error={errors.dueAt || assign.fields.dueAt} /> : null}
        </Stack>
        {can(me, "TRAINING_RELEASE") ? (
          <Stack gap={3}>
            <Check
              label="Ya tomaron la capacitación en sitio"
              hint="Queda registrada y el plazo corre desde ese día."
              checked={trained}
              onChange={setTrained}
            />
            {trained ? <DateField label="¿Qué día?" value={trainedAt} onChange={fix("trainedAt", setTrainedAt)} max={now} error={errors.trainedAt || assign.fields.trainedAt} /> : null}
          </Stack>
        ) : null}
        <Problem of={assign.problem} />
      </Stack>
    </Dialog>
  );
}
