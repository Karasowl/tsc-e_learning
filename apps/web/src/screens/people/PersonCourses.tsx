"use client";

/** Expediente, cursos: lo que tiene que hacer, en orden de urgencia, y qué le falta para subir. */
import { BookPlus, CircleCheck, ClipboardList, Hammer, Milestone, TrendingUp } from "lucide-react";
import { api } from "@/lib/api";
import type { AssignmentRow, AssignResult, PersonFile, TrainingStatus } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { firstName, plural } from "@/lib/format";
import { can, useMe } from "@/lib/session";
import { AssignmentsTable, refreshAssignments, useAssignmentActions } from "@/parts/assignments";
import { ReinforcementItem } from "@/parts/rows";
import { Button, Card, confirmAction, Empty, List, ListItem, Menu, Row, Section, Stack, StepsMeter, TrainingPill } from "@/ui";

/** Lo que urge va primero, y lo que ya está al final. */
const URGENCY: Record<TrainingStatus, number> = {
  OVERDUE: 0,
  EXPIRED: 1,
  REINFORCEMENT: 2,
  WAITING_SESSION: 3,
  IN_PROGRESS: 4,
  NOT_STARTED: 5,
  COMPLETED: 6,
  SUSPENDED: 7
};
const byUrgency = (a: AssignmentRow, b: AssignmentRow) =>
  URGENCY[a.overdue ? "OVERDUE" : a.status] - URGENCY[b.overdue ? "OVERDUE" : b.status] || (a.dueAt ?? "9").localeCompare(b.dueAt ?? "9");

export function PersonCourses({ file, onAssign }: { file: PersonFile; onAssign: (() => void) | null }) {
  const me = useMe();
  const { person, assignments, reinforcements, nextProfile } = file;
  const actions = useAssignmentActions();
  const pending = reinforcements.filter((row) => row.status === "PENDING");
  // La ruta de puestos es para quien está en ella o apenas empieza, no para el personal de oficina.
  const onRoute = person.jobProfile !== null || person.roles.every((role) => role === "STUDENT");
  return (
    <Stack gap={6}>
      {pending.length > 0 && can(me, "TRAINING_RELEASE") ? (
        <Section title="Espera refuerzo" icon={Hammer} count={pending.length}>
          <Card flush>
            <List>
              {pending.map((row) => (
                <ReinforcementItem key={row.id} row={row} hidePerson />
              ))}
            </List>
          </Card>
        </Section>
      ) : null}
      {assignments.length > 0 ? (
        <AssignmentsTable
          label={`Cursos de ${person.name}`}
          rows={[...assignments].sort(byUrgency)}
          hide={["person", "service"]}
          menu={(row) => {
            const items = actions.menu([row]);
            return items.length > 0 ? <Menu label={`Acciones para ${row.course.title}`} items={items} /> : null;
          }}
        />
      ) : (
        <Empty
          icon={ClipboardList}
          title={person.roles.includes("STUDENT") ? `${firstName(person.name)} todavía no tiene cursos` : "No lleva cursos"}
          action={
            onAssign ? (
              <Button icon={BookPlus} onClick={onAssign}>
                Asignar cursos
              </Button>
            ) : null
          }
        >
          {person.roles.includes("STUDENT")
            ? "Los que pide su servicio o su puesto le llegan solos. También puedes asignarle otros."
            : "Su cuenta es solo del personal. Aquí saldrían los cursos que tome."}
        </Empty>
      )}
      {nextProfile && nextProfile.total > 0 && onRoute ? <NextProfile file={file} next={nextProfile} canAssign={onAssign !== null} /> : null}
      {actions.dialog}
    </Stack>
  );
}

/** Qué le falta para el siguiente puesto de la ruta. */
function NextProfile({ file: { person, assignments }, next, canAssign }: { file: PersonFile; next: NonNullable<PersonFile["nextProfile"]>; canAssign: boolean }) {
  const status = (courseId: string) => assignments.find((row) => row.course.id === courseId)?.status;
  const unassigned = next.missing.filter((course) => [undefined, "SUSPENDED"].includes(status(course.id)));
  const assign = useAction(() => api.post<AssignResult>("/assignments", { courseIds: unassigned.map((course) => course.id), userIds: [person.id] }), {
    ok: (result) => result.message,
    onDone: refreshAssignments
  });
  const promote = useAction(() => api.put<PersonFile>(`/people/${person.id}`, { name: person.name, jobProfileId: next.id }), {
    ok: `${person.name} ya es ${next.name}.`,
    onDone: () => refresh("/people", "/job-profiles", "/assignments")
  });
  const ready = next.done === next.total;
  const askAssign = async () => {
    const sure = await confirmAction({
      title: `¿Asignarle ${plural(unassigned.length, "curso", "cursos")} a ${person.name}?`,
      body: `${unassigned.map((course) => course.title).join(", ")}. Es lo que le falta para ${next.name}.`,
      confirm: "Asignar"
    });
    if (sure) {
      await assign.run();
    }
  };
  const askPromote = async () => {
    const sure = await confirmAction({
      title: `¿Subir a ${person.name} a ${next.name}?`,
      body: "Cambia su puesto en su expediente y le llegan los cursos que pida ese puesto.",
      confirm: `Subir a ${next.name}`
    });
    if (sure) {
      await promote.run();
    }
  };
  return (
    <Section
      title={`Para ${person.jobProfile ? "subir a" : "el puesto de"} ${next.name}`}
      icon={Milestone}
      lead={ready ? `Ya tiene todo lo que pide el puesto.` : `Lleva ${next.done} de ${plural(next.total, "curso", "cursos")} que pide el puesto.`}
    >
      <Card flush>
        <div style={{ padding: "var(--s-5) var(--s-5) var(--s-4)" }}>
          <StepsMeter done={next.done} total={next.total} label={`Avance para ${next.name}`} tone={ready ? "ok" : "red"} />
        </div>
        {next.missing.length > 0 ? (
          <List label={`Lo que le falta para ${next.name}`}>
            {next.missing.map((course) => {
              const now = status(course.id);
              return <ListItem key={course.id} title={course.title} status={now ? <TrainingPill of={now} /> : null} detail={now ? null : "No lo tiene asignado"} />;
            })}
          </List>
        ) : null}
      </Card>
      {ready && person.canEdit ? (
        <Row>
          <Button icon={TrendingUp} busy={promote.busy} onClick={() => void askPromote()}>
            Subir a {next.name}
          </Button>
        </Row>
      ) : canAssign && unassigned.length > 0 ? (
        <Row>
          <Button icon={BookPlus} busy={assign.busy} onClick={() => void askAssign()}>
            Asignarle lo que falta
          </Button>
        </Row>
      ) : ready ? (
        <Row gap={2}>
          <CircleCheck aria-hidden size={18} />
          Pide a la administración que lo suba de puesto.
        </Row>
      ) : null}
    </Section>
  );
}
