"use client";

/**
 * Ventana para dar de alta a alguien o corregir sus datos.
 *
 *   <PersonForm onClose={close} onCreated={(created) => access.show(created.access, created.person.name)} />
 *   <PersonForm person={file.person} onClose={close} onSaved={...} />
 */
import { api } from "@/lib/api";
import type { IsoDate, JobProfile, PersonCreated, PersonFile, PersonInput, Role, ServiceRow } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { useForm } from "@/lib/form";
import { phoneText } from "@/lib/format";
import { navigate } from "@/lib/router";
import { serviceOption } from "@/parts/filters";
import { Button, Callout, DateField, Dialog, Grid, Problem, SelectField, Stack, TextField } from "@/ui";
import { MovePreviewNote } from "./MovePreview";
import { PositionField } from "./PositionField";

type Existing = PersonFile["person"];

/** Un puesto que no está en la ruta de crecimiento: se escribe a mano. */
const OTHER = "otro";

const VERB: Partial<Record<Role, { title: string; save: string }>> = {
  ADMIN: { title: "Administrador nuevo", save: "Dar de alta" },
  TEACHER: { title: "Instructor nuevo", save: "Dar de alta" }
};

export function PersonForm({
  person,
  searched = "",
  roles,
  onClose,
  onCreated,
  onSaved
}: {
  /** A quién se corrige. Sin esto es un alta. */
  person?: Existing;
  /** Lo que se buscó y no estaba: si es un nombre o un celular, ya sale escrito. */
  searched?: string;
  /** Solo al dar de alta a alguien del personal. */
  roles?: Role[];
  onClose: () => void;
  onCreated?: (created: PersonCreated) => void;
  onSaved?: (file: PersonFile, changes: { linkExpired: boolean }) => void;
}) {
  const form = useForm({
    name: person?.name ?? (/^[\p{L}\s.'-]+$/u.test(searched) ? searched : ""),
    phone: phoneText(person?.phone ?? (/^[\d\s()+-]{10,}$/.test(searched) ? searched : "")),
    employeeCode: person?.employeeCode ?? "",
    email: person?.email ?? "",
    job: person?.jobProfile?.id ?? (person?.jobTitle ? OTHER : ""),
    jobTitle: person && !person.jobProfile ? (person.jobTitle ?? "") : "",
    hiredAt: person?.hiredAt ?? (null as IsoDate | null),
    serviceId: "",
    position: ""
  });
  const { values, changes } = form;
  const profiles = useApi<JobProfile[]>("/job-profiles");
  const services = useApi<ServiceRow[]>(person ? null : "/services", { status: "ACTIVE" });

  const linkExpired = person?.status === "INVITED" && ("phone" in changes || "email" in changes);
  const save = useAction(
    async () => {
      const input = toInput(values);
      if (!person) {
        onCreated?.(await api.post<PersonCreated>("/people", { ...input, ...(roles ? { roles } : {}) }));
      } else {
        onSaved?.(await api.put<PersonFile>(`/people/${person.id}`, onlyChanged(input, changes)), { linkExpired });
      }
    },
    {
      inline: true,
      onDone: () => {
        refresh("/people", "/staff", "/services", "/job-profiles");
        onClose();
      }
    }
  );

  const jobs = (profiles.data ?? []).filter((profile) => profile.active || profile.id === person?.jobProfile?.id);
  const profile = jobs.find((item) => item.id === values.job);
  const text = roles?.[0] ? VERB[roles[0]] : undefined;
  const repeated = save.problem?.code === "DUPLICATE" ? takenValue(save.fields, values) : null;

  return (
    <Dialog
      open
      size="large"
      title={person ? `Datos de ${person.name}` : (text?.title ?? "Dar de alta")}
      lead="Puede entrar con su celular, su número de empleado o su correo. Con uno basta."
      dirty={form.dirty}
      onClose={onClose}
      onSubmit={() => void save.run()}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" busy={save.busy} disabled={person !== undefined && !form.dirty}>
            {person ? "Guardar datos" : (text?.save ?? "Dar de alta")}
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        <TextField
          label="Nombre completo"
          hint="Como debe salir en sus constancias."
          autoCapitalize="words"
          maxLength={120}
          autoFocus={!person}
          error={save.fields.name}
          {...form.field("name")}
        />
        <Grid min={240} gap={5}>
          <TextField
            label="Celular"
            hint="Ahí le llega su enlace por WhatsApp."
            type="tel"
            inputMode="tel"
            optional
            maxLength={30}
            error={save.fields.phone}
            {...form.field("phone")}
          />
          <TextField
            label="Número de empleado"
            hint="Como viene en su credencial."
            autoCapitalize="characters"
            optional
            maxLength={40}
            error={save.fields.employeeCode}
            {...form.field("employeeCode")}
          />
          <TextField
            label="Correo"
            hint="Si tiene, también le llegan avisos ahí."
            type="email"
            inputMode="email"
            optional
            error={save.fields.email}
            {...form.field("email")}
          />
        </Grid>
        {repeated ? (
          <Callout
            tone="warn"
            action={
              <Button
                size="sm"
                onClick={() => {
                  onClose();
                  void navigate(`/gestion/personas?search=${encodeURIComponent(repeated)}`);
                }}
              >
                Ver esa cuenta
              </Button>
            }
          >
            Si es la misma persona, no hace falta otra cuenta: abre la que ya tiene.
          </Callout>
        ) : null}
        {linkExpired ? (
          <Callout tone="warn">El enlace que ya le mandaste deja de servir. Al guardar, mándale uno nuevo.</Callout>
        ) : null}
        <Grid min={240} gap={5}>
          <DateField label="Fecha de ingreso" optional error={save.fields.hiredAt} {...form.field("hiredAt")} />
          <SelectField
            label="Puesto"
            optional
            empty="Sin puesto"
            options={[...jobs.map((item) => ({ value: item.id, label: item.name })), { value: OTHER, label: "Otro puesto" }]}
            error={save.fields.jobProfileId}
            {...form.field("job")}
          />
          {values.job === OTHER ? (
            <TextField label="¿Qué puesto?" placeholder="Coordinación de operaciones" maxLength={80} error={save.fields.jobTitle} {...form.field("jobTitle")} />
          ) : null}
          {person ? null : (
            <SelectField
              label="Servicio"
              optional
              empty="Sin servicio por ahora"
              options={(services.data ?? []).map(serviceOption)}
              error={save.fields.serviceId}
              {...form.field("serviceId")}
            />
          )}
        </Grid>
        {values.serviceId ? (
          <PositionField serviceId={values.serviceId} usual={profile?.name ?? null} error={save.fields.position} {...form.field("position")} />
        ) : null}
        {person && "job" in changes ? (
          <MovePreviewNote personId={person.id} change={{ jobProfileId: profile?.id ?? "" }} disabled={person.status === "DISABLED"} />
        ) : null}
        {Object.keys(save.fields).length > 0 ? null : <Problem of={save.problem} />}
      </Stack>
    </Dialog>
  );
}

type Values = {
  name: string;
  phone: string;
  employeeCode: string;
  email: string;
  job: string;
  jobTitle: string;
  hiredAt: IsoDate | null;
  serviceId: string;
  position: string;
};

function toInput(values: Values): PersonInput {
  const written = values.job === OTHER;
  return {
    name: values.name,
    phone: values.phone,
    employeeCode: values.employeeCode,
    email: values.email,
    jobProfileId: written ? null : values.job,
    jobTitle: written ? values.jobTitle : null,
    hiredAt: values.hiredAt,
    serviceId: values.serviceId,
    position: values.serviceId ? values.position : null
  };
}

/** Solo lo que se tocó: lo demás se queda como está, aunque alguien más lo haya cambiado mientras tanto. */
function onlyChanged(input: PersonInput, changes: Partial<Values>): PersonInput {
  const { name, phone, employeeCode, email, jobProfileId, jobTitle, hiredAt } = input;
  return {
    name,
    ...("phone" in changes ? { phone } : {}),
    ...("employeeCode" in changes ? { employeeCode } : {}),
    ...("email" in changes ? { email } : {}),
    ...("job" in changes || "jobTitle" in changes ? { jobProfileId, jobTitle } : {}),
    ...("hiredAt" in changes ? { hiredAt } : {})
  };
}

/** El dato que ya es de alguien más, para poder abrir esa cuenta. */
const takenValue = (fields: Record<string, string>, values: Values) =>
  fields.phone ? values.phone.replace(/\D/g, "").slice(-10) : fields.employeeCode ? values.employeeCode.trim() : fields.email ? values.email.trim() : null;
