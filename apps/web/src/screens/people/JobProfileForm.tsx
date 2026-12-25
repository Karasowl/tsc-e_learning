"use client";

/** Un puesto de la ruta: su nombre, su escalón y los cursos que pide. */
import { useState } from "react";
import { api } from "@/lib/api";
import type { AssignReach, CourseRef, JobProfile, JobProfileInput } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { useForm } from "@/lib/form";
import { listText, plural } from "@/lib/format";
import { refreshAssignments } from "@/parts/assignments";
import { Button, Callout, CoursePicker, Dialog, NumberField, Problem, Stack, TextArea, TextField } from "@/ui";
import { placeText } from "./job-profile-words";

/** Lo que cambia con los puestos: también el nombre con el que los piden los servicios. */
export const refreshProfiles = () => {
  refresh("/job-profiles");
  refreshAssignments();
};

export function JobProfileForm({ profile, all, onClose }: { profile?: JobProfile | undefined; all: JobProfile[]; onClose: () => void }) {
  const others = all.filter((other) => other.id !== profile?.id);
  const form = useForm({
    name: profile?.name ?? "",
    description: profile?.description ?? "",
    level: (profile?.level ?? Math.min(100, Math.max(0, ...others.map((other) => other.level)) + 1)) as number | null,
    courses: (profile?.courses ?? []) as CourseRef[]
  });
  const { name, level, courses } = form.values;
  const [checked, setChecked] = useState(false);

  const added = profile ? courses.filter((course) => !profile.courses.some((old) => old.id === course.id)) : [];
  const removed = profile ? profile.courses.filter((old) => !courses.some((course) => course.id === old.id)) : [];
  // Sin dejar a la vista la cuenta anterior: sería la de otros cursos.
  const reach = useApi<AssignReach>(profile && profile.people > 0 && added.length > 0 ? `/job-profiles/${profile.id}/reach` : null, {
    courseIds: added.map((course) => course.id).join(",")
  });
  const receive = added.length > 0 ? (reach.data?.receive ?? 0) : 0;

  const wrongName = name.trim().length < 2 ? "Escribe cómo se llama el puesto." : undefined;
  const wrongLevel = level === null ? "Escribe un número." : undefined;
  const save = useAction(
    (input: JobProfileInput) => (profile ? api.put<JobProfile>(`/job-profiles/${profile.id}`, input) : api.post<JobProfile>("/job-profiles", input)),
    {
      inline: true,
      ok: (saved) =>
        profile ? `Cambios guardados.${receive > 0 ? ` Se le asignó a ${plural(receive, "persona", "personas")}.` : ""}` : `${saved.name} ya está en la ruta.`,
      onDone: () => {
        refreshProfiles();
        onClose();
      }
    }
  );
  return (
    <Dialog
      open
      size="large"
      title={profile ? `Editar ${profile.name}` : "Nuevo puesto"}
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => {
        setChecked(true);
        if (!wrongName && level !== null && level <= 100) {
          void save.run({ name: name.trim(), description: form.values.description.trim() || null, level, courseIds: courses.map((course) => course.id) });
        }
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy}>
            {!profile ? "Agregar puesto" : receive > 0 ? `Guardar y asignar a ${plural(receive, "persona", "personas")}` : "Guardar cambios"}
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        <TextField label="Nombre del puesto" maxLength={80} autoFocus={!profile} {...form.field("name")} error={(checked ? wrongName : undefined) ?? save.fields.name} />
        <TextArea label="Qué hace" optional rows={2} maxLength={500} {...form.field("description")} error={save.fields.description} />
        <NumberField
          label="Escalón"
          hint={level === null ? "El 1 es por donde se empieza." : placeText(others, level)}
          max={100}
          {...form.field("level")}
          error={(checked ? wrongLevel : undefined) ?? save.fields.level}
        />
        <CoursePicker
          label="Cursos que pide"
          hint="Se le asignan solos a quien tenga este puesto. Solo salen los publicados."
          optional
          give
          value={courses}
          onChange={(next) => form.set({ courses: next })}
          error={save.fields.courseIds}
        />
        <Changes profile={profile} added={added} removed={removed} reach={reach.data} failed={reach.problem !== undefined} />
        <Problem of={save.problem} />
      </Stack>
    </Dialog>
  );
}

/** Qué le va a pasar a la gente de este puesto al guardar. */
function Changes({
  profile,
  added,
  removed,
  reach,
  failed
}: {
  profile: JobProfile | undefined;
  added: CourseRef[];
  removed: CourseRef[];
  reach: AssignReach | undefined;
  failed: boolean;
}) {
  if (!profile || profile.people === 0 || added.length + removed.length === 0) {
    return null;
  }
  const titles = (courses: CourseRef[]) => listText(courses.map((course) => course.title));
  return (
    <div role="status">
      <Callout title={profile.people === 1 ? "Una persona tiene este puesto" : `${profile.people} personas tienen este puesto`}>
        {added.length === 0 ? null : reach ? (
          <p>{reachText(titles(added), added.length > 1, reach)}</p>
        ) : (
          <p>{failed ? `Al guardar se les asigna ${titles(added)} a quienes no lo tengan.` : "Contando a cuántas les llega…"}</p>
        )}
        {removed.length > 0 ? (
          <p>
            {titles(removed)} ya no se {removed.length > 1 ? "van" : "va"} a pedir. Quien ya {removed.length > 1 ? "los" : "lo"} tiene asignado se queda con{" "}
            {removed.length > 1 ? "ellos" : "él"}.
          </p>
        ) : null}
      </Callout>
    </div>
  );
}

/** "Al guardar, Primeros auxilios le llega a 73. Las otras 4 ya lo tienen." */
function reachText(what: string, several: boolean, { people, receive }: AssignReach): string {
  const one = people === 1;
  const [arrive, them, have] = [`${one ? "le" : "les"} ${several ? "llegan" : "llega"}`, several ? "los" : "lo", people - receive];
  if (receive === 0) {
    return one ? `Ya tiene ${what}, así que no le llega nada nuevo.` : `Ya tienen ${what}, así que no les llega nada nuevo.`;
  }
  if (have === 0) {
    return `Al guardar ${arrive} ${what}.`;
  }
  return `Al guardar ${arrive} ${what} a ${plural(receive, "persona", "personas")}. ${have === 1 ? `La otra ya ${them} tiene.` : `Las otras ${have} ya ${them} tienen.`}`;
}
