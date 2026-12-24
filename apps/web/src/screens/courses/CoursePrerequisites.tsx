"use client";

/** Los cursos que hay que acreditar antes de empezar este. */
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { api } from "@/lib/api";
import type { CourseEditor, CourseRef } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { CourseIcon } from "@/parts/course";
import { Button, Callout, Card, CoursePicker, Dialog, IconButton, List, ListItem, Problem, Section, Soft, Stack } from "@/ui";
import type { CourseEditing } from "./course-editing";
import { coursePath } from "./course-words";

/** Más que estos es pedir de más, y la API no los acepta. */
const MOST = 10;

export function CoursePrerequisites({ editing: { course, path, act, show, busy } }: { editing: CourseEditing }) {
  const [adding, setAdding] = useState(false);
  const { prerequisites } = course;
  const save = (courses: CourseRef[]) => api.put<CourseEditor>(`${path}/prerequisites`, { courseIds: courses.map((item) => item.id) });
  return (
    <Section
      title="Cursos que se piden antes"
      lead={prerequisites.length > 0 ? "Este no se abre hasta que los acrediten." : null}
      action={
        prerequisites.length < MOST ? (
          <Button size="sm" icon={Plus} onClick={() => setAdding(true)}>
            Agregar curso
          </Button>
        ) : null
      }
    >
      {prerequisites.length > 0 ? (
        <Card flush>
          <List label="Cursos que se piden antes">
            {prerequisites.map((item) => (
              <ListItem
                key={item.id}
                start={<CourseIcon kind={item.kind} />}
                title={item.title}
                end={
                  <>
                    <Button size="sm" variant="quiet" href={coursePath(item.id)}>
                      Ver
                    </Button>
                    <IconButton
                      icon={X}
                      label={`Dejar de pedir ${item.title}`}
                      disabled={busy}
                      onClick={() => void act(() => save(prerequisites.filter((other) => other.id !== item.id)))}
                    />
                  </>
                }
              />
            ))}
          </List>
        </Card>
      ) : (
        <Soft>No pide ninguno: se puede empezar desde que se asigna.</Soft>
      )}
      {adding ? <AddCourses course={course} onClose={() => setAdding(false)} onSave={async (added) => show(await save([...prerequisites, ...added]))} /> : null}
    </Section>
  );
}

function AddCourses({ course, onSave, onClose }: { course: CourseEditor; onSave: (added: CourseRef[]) => Promise<void>; onClose: () => void }) {
  const [courses, setCourses] = useState<CourseRef[]>([]);
  const [missing, setMissing] = useState(false);
  const save = useAction(onSave, { inline: true, onDone: onClose });
  const room = MOST - course.prerequisites.length;
  const over = courses.length > room;
  return (
    <Dialog
      open
      title={`¿Qué se pide antes de ${course.title}?`}
      onClose={onClose}
      dirty={courses.length > 0}
      onSubmit={() => {
        setMissing(true);
        if (courses.length > 0 && !over) {
          void save.run(courses);
        }
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            Pedirlos antes
          </Button>
        </>
      }
    >
      <Stack gap={4}>
        <CoursePicker
          label="Cursos"
          hint="Solo salen los publicados."
          value={courses}
          onChange={(next) => {
            setCourses(next);
            save.clear();
          }}
          exclude={[course.id, ...course.prerequisites.map((item) => item.id)]}
          error={over ? `Se pueden pedir hasta ${MOST}. Quita ${courses.length - room}.` : missing && courses.length === 0 ? "Escoge por lo menos uno." : save.fields.courseIds}
        />
        {course.status === "PUBLISHED" ? <Callout>Quien ya lo acreditó no pierde nada. A los demás se les cierra hasta que acrediten los que agregues.</Callout> : null}
        <Problem of={save.fields.courseIds ? null : save.problem} />
      </Stack>
    </Dialog>
  );
}
