"use client";

/** Un curso nuevo en tres pasos: qué es, cómo se llama y para quién. Al terminar abre el editor. */
import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, ClipboardList } from "lucide-react";
import { api } from "@/lib/api";
import type { CourseCreateInput, CourseEditor, CourseKind, ServiceRef, ServiceRow } from "@/lib/contract";
import { fill, refresh, useAction, useApi } from "@/lib/data";
import { useDirtyGuard, useForm } from "@/lib/form";
import { navigate, useQuery } from "@/lib/router";
import { useMe } from "@/lib/session";
import {
  Bones,
  Button,
  Buttons,
  Callout,
  Card,
  Choice,
  Page,
  PageHeader,
  Problem,
  ServicePicker,
  Soft,
  Stack,
  StepsMeter,
  TextArea,
  TextField,
  type ChoiceOption
} from "@/ui";
import { audienceOptions, coursePath, TITLE_MAX } from "./course-words";
import { ServiceLineField } from "./ServiceLineField";
import styles from "./new-course.module.css";

const KINDS: ReadonlyArray<ChoiceOption<CourseKind>> = [
  { value: "COURSE", label: "Un curso", hint: "Enseña un tema: control de accesos, primeros auxilios, uso del radio.", icon: BookOpen },
  { value: "SITE_ORDERS", label: "Las consignas de un servicio", hint: "Lo que hay que saber para trabajar ahí: accesos, teléfonos y a quién se reporta.", icon: ClipboardList }
];

export default function NewCourse() {
  const [{ kind, serviceId }] = useQuery({ kind: "", serviceId: "" });
  const services = useApi<ServiceRow[]>("/services");
  // La pantalla de un servicio que todavía no tiene consignas manda aquí con las dos cosas escogidas.
  const from = services.data?.find((service) => service.id === serviceId);
  return (
    <Page width="narrow">
      <PageHeader title="Curso nuevo" back={{ href: "/gestion/cursos", label: "Cursos" }} lead="Tres pasos cortos. Después lo llenas con calma." />
      {serviceId && services.loading ? (
        <Bones rows={2} height={96} />
      ) : (
        <Wizard
          kind={KINDS.find((option) => option.value === kind)?.value ?? null}
          service={from ? { id: from.id, name: from.name, clientId: from.client?.id ?? null, clientName: from.client?.name ?? null } : null}
          services={services.data ?? []}
        />
      )}
    </Page>
  );
}

type Draft = {
  kind: CourseKind | null;
  title: string;
  excerpt: string;
  audience: CourseEditor["audience"];
  serviceLine: string;
  service: ServiceRef | null;
};

/** Lo que falta en cada paso para seguir, o null. */
function missingIn(step: number, { kind, title, service }: Draft): string | null {
  if (step === 1) {
    return kind ? null : "Escoge uno para continuar.";
  }
  if (step === 2) {
    return kind === "SITE_ORDERS" || title.trim() ? null : "Ponle nombre al curso.";
  }
  return kind === "SITE_ORDERS" && !service ? "Escoge de qué servicio son." : null;
}

function toInput({ kind, title, excerpt, audience, serviceLine, service }: Draft): CourseCreateInput {
  const common = { title: title.trim(), excerpt: excerpt.trim() || null };
  return kind === "SITE_ORDERS"
    ? { ...common, kind, ...(service ? { serviceId: service.id } : {}) }
    : { ...common, kind: "COURSE", audience, serviceLine: serviceLine.trim() || null };
}

function Wizard({ kind: asked, service, services }: { kind: CourseKind | null; service: ServiceRef | null; services: ServiceRow[] }) {
  const me = useMe();
  const form = useForm<Draft>({ kind: asked, title: "", excerpt: "", audience: "SELECTED", serviceLine: "", service });
  const { values, set } = form;
  const [step, setStep] = useState(asked ? 2 : 1);
  const [checked, setChecked] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const orders = values.kind === "SITE_ORDERS";
  const missing = missingIn(step, values);
  const error = checked && missing ? missing : undefined;
  const written = orders && services.some((item) => item.id === values.service?.id && item.siteOrders !== "MISSING");

  const create = useAction((input: CourseCreateInput) => api.post<CourseEditor>("/admin/courses", input), {
    inline: true,
    onDone: (course) => {
      fill(`/admin/courses/${course.id}`, course);
      refresh("/admin/courses?", "/services", "/dashboard");
      setCreatedId(course.id);
    }
  });
  // Ya creado no hay nada que cuidar: se deja de preguntar y entonces se abre.
  useDirtyGuard((values.title.trim() !== "" || values.excerpt.trim() !== "") && createdId === null);
  useEffect(() => {
    if (createdId) {
      void navigate(coursePath(createdId), { replace: true });
    }
  }, [createdId]);

  const go = (next: number) => {
    setChecked(false);
    create.clear();
    setStep(next);
  };
  // Lo que se lee en voz alta sigue en el paso que se acaba de abrir. En el del nombre, el foco va directo al campo.
  useEffect(() => {
    if (step !== 1) {
      window.scrollTo(0, 0);
    }
    if (step === 3) {
      heading.current?.focus({ preventScroll: true });
    }
  }, [step]);

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (missing) {
          setChecked(true);
        } else if (step < 3) {
          go(step + 1);
        } else {
          void create.run(toInput(values));
        }
      }}
    >
      <Stack gap={5}>
        <div className={styles.progress}>
          <Soft small>Paso {step} de 3</Soft>
          <StepsMeter done={step} total={3} label="Pasos" />
        </div>
        <Card roomy>
          <Stack gap={5}>
            <h2 ref={heading} tabIndex={-1} className={styles.question}>
              {step === 1 ? "¿Qué vas a crear?" : step === 2 ? (orders ? "¿Cómo se llaman?" : "¿Cómo se llama?") : orders ? "¿De qué servicio son?" : "¿Para quién es?"}
            </h2>
            {step === 1 ? (
              <Choice label="Qué vas a crear" hideLabel value={values.kind} onChange={(kind) => set({ kind })} options={KINDS} error={error} />
            ) : null}
            {step === 2 ? (
              <>
                <TextField
                  key={values.kind}
                  autoFocus
                  label={orders ? "Nombre de las consignas" : "Nombre del curso"}
                  hint={orders ? "Si lo dejas vacío, se llaman como su servicio." : "Como lo va a leer tu gente en su teléfono."}
                  placeholder={orders ? `Consignas de ${values.service?.name ?? "Planta Norte"}` : "Control de accesos"}
                  optional={orders}
                  maxLength={TITLE_MAX}
                  error={error ?? create.fields.title}
                  {...form.field("title")}
                />
                <TextArea
                  label="¿Para qué sirve?"
                  hint="Una frase. Sale debajo del nombre."
                  optional
                  rows={2}
                  maxLength={400}
                  error={create.fields.excerpt}
                  {...form.field("excerpt")}
                />
              </>
            ) : null}
            {step === 3 && orders ? (
              <>
                <ServicePicker
                  single
                  label="Servicio"
                  hint="Le van a llegar a toda la gente que trabaje ahí. Nacen con sus ocho apartados y una guía de qué escribir en cada uno."
                  value={values.service ? [values.service] : []}
                  onChange={([next]) => set({ service: next ?? null })}
                  error={error ?? create.fields.serviceId}
                />
                {written && values.service ? (
                  <Callout
                    tone="warn"
                    title={`${values.service.name} ya tiene consignas`}
                    action={<Button href={`/gestion/servicios/${values.service.id}`}>Ver el servicio</Button>}
                  >
                    Si solo cambió algo, corrige las que ya están. Con dos, su gente tendría que tomar las dos.
                  </Callout>
                ) : null}
              </>
            ) : null}
            {step === 3 && !orders ? (
              <>
                <Choice
                  label="Para quién es"
                  hideLabel
                  value={values.audience}
                  onChange={(audience) => set({ audience })}
                  options={audienceOptions(me)}
                  error={create.fields.audience}
                />
                <ServiceLineField error={create.fields.serviceLine} {...form.field("serviceLine")} />
              </>
            ) : null}
            <Problem of={create.problem} />
          </Stack>
        </Card>
        <div className={styles.foot}>
          <Buttons>
            {step > 1 ? (
              <Button onClick={() => go(step - 1)} disabled={create.busy || createdId !== null}>
                Regresar
              </Button>
            ) : null}
            <Button variant="primary" type="submit" busy={create.busy || createdId !== null} iconEnd={step < 3 ? ArrowRight : undefined}>
              {step < 3 ? "Continuar" : orders ? "Crear consignas" : "Crear curso"}
            </Button>
          </Buttons>
        </div>
      </Stack>
    </form>
  );
}
