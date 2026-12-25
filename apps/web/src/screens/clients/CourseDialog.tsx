"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { api } from "@/lib/api";
import type { CourseOption, CourseRef, ServiceCourseInput, ServiceCourseRow, ServiceDetail } from "@/lib/contract";
import { useAction, useApi } from "@/lib/data";
import { useForm } from "@/lib/form";
import { plural } from "@/lib/format";
import { askText, Button, Callout, Chips, Choice, CoursePicker, Dialog, NumberField, Problem, Stack } from "@/ui";
import { usePositions } from "./AddPeople";
import { unique } from "./pieces";
import { appliesTo, daysText } from "./words";

export type CoursesSaved = { service: ServiceDetail; assigned: number };

/**
 * La API recibe la lista completa. Se arma con la más reciente, para no quitar lo que otra
 * persona acaba de agregar.
 */
export async function changeCourses(
  serviceId: string,
  change: (courses: ServiceCourseInput[]) => ServiceCourseInput[]
): Promise<CoursesSaved> {
  const { courses } = await api.get<ServiceDetail>(`/services/${serviceId}`);
  const current = courses.map(({ course, dueDays, positions }) => ({ courseId: course.id, dueDays, positions }));
  return api.put<CoursesSaved>(`/services/${serviceId}/courses`, { courses: change(current) });
}

/** A cuántas de las personas que trabajan ahí les toca. */
function reach(count: number, total: number): string {
  if (count === total) {
    return total === 1 ? "Le toca a la única persona que trabaja aquí." : `Les toca a las ${total} personas que trabajan aquí.`;
  }
  return count === 0
    ? "Hoy no le toca a nadie de los que trabajan aquí."
    : `${count === 1 ? "Le" : "Les"} toca a ${count} de las ${total} personas que trabajan aquí.`;
}

/** Un curso que pide el servicio: cuál, a qué puestos y con cuánto plazo. Con `row`, se corrige uno que ya está. */
export function CourseDialog({
  service,
  row,
  onClose,
  onSaved
}: {
  service: ServiceDetail;
  row?: ServiceCourseRow | undefined;
  onClose: () => void;
  onSaved: (service: ServiceDetail) => void;
}) {
  const form = useForm<{ course: CourseRef | null; dueDays: number | null; who: "all" | "some"; positions: string[] }>({
    course: row?.course ?? null,
    dueDays: row?.dueDays ?? null,
    who: row && row.positions.length > 0 ? "some" : "all",
    positions: row?.positions ?? []
  });
  const { course, dueDays, who, positions } = form.values;
  const [checked, setChecked] = useState(false);
  const known = usePositions(service);
  const options = useApi<CourseOption[]>("/admin/courses/options", { give: 1 });
  const usual = options.data?.find((option) => option.id === course?.id)?.dueDays;

  const only = who === "some" ? positions : [];
  const badDays = dueDays !== null && (dueDays < 1 || dueDays > 365);
  const ready = course !== null && !badDays && (who === "all" || positions.length > 0);
  const save = useAction(
    (courseId: string) =>
      changeCourses(service.id, (courses) => [...courses.filter((other) => other.courseId !== courseId), { courseId, dueDays, positions: only }]),
    {
      ok: ({ assigned }) => {
        const done = row ? "Cambios guardados" : `${service.name} ya pide ${course?.title}`;
        return assigned > 0 ? `${done}. Se le asignó a ${plural(assigned, "persona", "personas")}.` : done;
      },
      inline: true,
      onDone: (done) => {
        onSaved(done.service);
        onClose();
      }
    }
  );

  const total = service.people;
  const now = service.peopleList.filter((person) => appliesTo(only, person.position));
  const before = row ? service.peopleList.filter((person) => appliesTo(row.positions, person.position)) : [];
  const leaving = before.filter((person) => !now.includes(person)).length;
  const addPosition = async () => {
    const name = await askText({ title: "Otro puesto", label: "Nombre del puesto", confirm: "Agregar puesto", maxLength: 80 });
    if (name) {
      form.set({ positions: unique([...positions, name]) });
    }
  };
  return (
    <Dialog
      open
      size={row ? "medium" : "large"}
      title={row ? row.course.title : `Agregar un curso a ${service.name}`}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => {
        setChecked(true);
        if (course && ready) {
          void save.run(course.id);
        }
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            {row ? "Guardar cambios" : "Agregar curso"}
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        {row ? null : (
          <CoursePicker
            label="¿Qué curso?"
            hint="Solo salen los publicados."
            single
            give
            value={course ? [course] : []}
            onChange={([next]) => form.set({ course: next ?? null })}
            exclude={service.courses.map((item) => item.course.id)}
            error={checked && !course ? "Escoge un curso." : undefined}
          />
        )}
        <Choice
          label="¿A quién se le pide?"
          value={who}
          onChange={(next) => form.set({ who: next })}
          columns={2}
          options={[
            { value: "all", label: "A todos los que trabajan aquí" },
            { value: "some", label: "Solo a ciertos puestos" }
          ]}
        />
        {who === "some" ? (
          <Stack gap={2}>
            <Chips
              label="¿A cuáles puestos?"
              value={positions}
              onChange={(next) => form.set({ positions: next })}
              options={unique([...known, ...positions]).map((name) => ({ value: name, label: name }))}
              error={checked && positions.length === 0 ? "Escoge al menos un puesto." : undefined}
            />
            <Button variant="quiet" size="sm" icon={Plus} onClick={() => void addPosition()}>
              Escribir otro puesto
            </Button>
          </Stack>
        ) : null}
        <NumberField
          label="¿En cuántos días lo tienen que terminar?"
          hint={`Si lo dejas vacío se usa el plazo del curso${usual ? `, que es de ${daysText(usual)}` : ""}.`}
          optional
          suffix="días"
          min={1}
          max={365}
          value={dueDays}
          onChange={(next) => form.set({ dueDays: next })}
        />
        <Callout>
          {total === 0
            ? "Todavía no trabaja nadie aquí. Se le va a asignar a quien vaya entrando."
            : [
                reach(now.length, total),
                row ? null : "Se asigna al guardar, y también a quien vaya entrando.",
                leaving === 1 ? "A 1 persona ya no le toca: si lo tiene pendiente, queda en pausa." : null,
                leaving > 1 ? `A ${leaving} personas ya no les toca: si lo tienen pendiente, queda en pausa.` : null
              ]
                .filter(Boolean)
                .join(" ")}
        </Callout>
        <Problem of={save.problem} />
      </Stack>
    </Dialog>
  );
}
