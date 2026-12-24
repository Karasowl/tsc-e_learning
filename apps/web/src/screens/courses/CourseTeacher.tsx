"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { CourseEditor, PersonOption } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { can, isAdmin, useMe } from "@/lib/session";
import { Button, Callout, Card, Dialog, PeoplePicker, PersonLine, Problem, Row, Section, Soft, Stack, toast } from "@/ui";
import { PART } from "./CourseChecklist";
import type { CourseEditing } from "./course-editing";

/** Quién da el curso. Lo cambia quien es administrador y ve todos los cursos. */
export function CourseTeacher({ editing }: { editing: CourseEditing }) {
  const me = useMe();
  const [choosing, setChoosing] = useState(false);
  const { teacher } = editing.course;
  return (
    <Section id={PART.teacher} title="Instructor" lead="Su nombre sale en el curso y en la constancia, y es a quien evalúa la encuesta.">
      <Card>
        <Row between>
          {teacher ? <PersonLine person={teacher} /> : <Soft>Todavía no tiene.</Soft>}
          {isAdmin(me) && can(me, "COURSES_ALL") ? (
            <Button size="sm" onClick={() => setChoosing(true)}>
              {teacher ? "Cambiar instructor" : "Escoger instructor"}
            </Button>
          ) : null}
        </Row>
      </Card>
      {choosing ? <TeacherDialog editing={editing} onClose={() => setChoosing(false)} /> : null}
    </Section>
  );
}

function TeacherDialog({ editing: { course, path, saving, show }, onClose }: { editing: CourseEditing; onClose: () => void }) {
  const [person, setPerson] = useState<PersonOption | null>(null);
  const [missing, setMissing] = useState(false);
  const save = useAction(
    async (teacherId: string) => {
      await saving.flush();
      return api.put<CourseEditor>(path, { teacherId });
    },
    {
      inline: true,
      onDone: (next) => {
        show(next);
        toast.ok(`Ahora lo da ${next.teacher?.name}`);
        onClose();
      }
    }
  );
  return (
    <Dialog
      open
      title={`¿Quién da ${course.title}?`}
      onClose={onClose}
      dirty={person !== null}
      onSubmit={() => {
        setMissing(true);
        if (person) {
          void save.run(person.id);
        }
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            Guardar instructor
          </Button>
        </>
      }
    >
      <Stack gap={4}>
        <PeoplePicker
          single
          label="Instructor"
          query={{ role: "TEACHER" }}
          blocked={(option) => (option.id === course.teacher?.id ? "Ya lo da" : null)}
          value={person ? [person] : []}
          onChange={([next]) => setPerson(next ?? null)}
          error={save.fields.teacherId ?? (missing && !person ? "Escoge a alguien." : undefined)}
        />
        {course.teacher ? <Callout>{course.teacher.name} deja de verlo entre sus cursos. Lo que ya calificó y las constancias que dio se quedan como están.</Callout> : null}
        <Problem of={save.fields.teacherId ? null : save.problem} />
      </Stack>
    </Dialog>
  );
}
