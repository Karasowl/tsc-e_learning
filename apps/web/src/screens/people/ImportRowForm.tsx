"use client";

/** Corregir un renglón de la lista. Mientras siga mal, la ventana se queda abierta y dice por qué. */
import { ArrowUpRight, Trash2 } from "lucide-react";
import type { ServiceRow } from "@/lib/contract";
import type { Action } from "@/lib/data";
import { useForm } from "@/lib/form";
import { phoneText } from "@/lib/format";
import { Button, Callout, Dialog, Grid, Problem, SelectField, Stack, TextField } from "@/ui";
import { serviceLabel, servicesNamed, shortLabel, type Draft, type Reviewed, type Work } from "./import-draft";
import { withoutEmpty } from "./import-reader";

export function ImportRowForm({
  row: { at, cells, result, message, fields, warning },
  left,
  services,
  draft,
  review,
  onClose,
  onNext,
  onRemove
}: {
  row: Reviewed;
  /** Cuántos faltan por corregir, contando este. */
  left: number;
  services: ServiceRow[];
  draft: Draft;
  review: Action<[Draft], Work>;
  onClose: () => void;
  /** Este ya quedó bien. */
  onNext: (work: Work) => void;
  onRemove: () => void;
}) {
  const matches = servicesNamed(services, cells.service ?? "");
  const [known] = matches.length === 1 ? matches : [];
  const form = useForm({
    name: cells.name,
    phone: phoneText(cells.phone),
    employeeCode: cells.employeeCode ?? "",
    email: cells.email ?? "",
    service: known ? serviceLabel(known) : (cells.service ?? ""),
    position: cells.position ?? "",
    hiredAt: cells.hiredAt ?? ""
  });
  const wrong = result === "FAILED";
  // El cursor cae en el primer dato que está mal, para corregirlo de una vez.
  const first = (["name", "phone", "employeeCode", "email", "position", "hiredAt"] as const).find((key) => fields[key]) ?? (fields.service ? null : "name");
  const field = (key: keyof typeof form.values) => ({ ...form.field(key), error: fields[key], autoFocus: key === first });
  const close = () => {
    review.clear();
    onClose();
  };
  const save = async () => {
    const next = await review.run({ ...draft, edits: new Map(draft.edits).set(at, withoutEmpty(form.values)) });
    if (next && next.rows.find((row) => row.at === at)?.result !== "FAILED") {
      onNext(next);
    }
  };
  return (
    <Dialog
      open
      size="large"
      title={wrong ? `Corregir a ${cells.name || "esta persona"}` : cells.name}
      {...(wrong && left > 1 ? { lead: `Quedan ${left} por corregir.` } : {})}
      dirty={form.dirty}
      onClose={close}
      onSubmit={() => void save()}
      footer={
        <>
          <Button variant="quiet" icon={Trash2} disabled={review.busy} onClick={onRemove}>
            Quitar de la lista
          </Button>
          <Button variant="primary" type="submit" busy={review.busy} disabled={!form.dirty}>
            {wrong && left > 1 ? "Corregir y seguir" : wrong ? "Corregir" : "Guardar cambios"}
          </Button>
        </>
      }
    >
      <Stack gap={5}>
        {wrong && Object.keys(fields).length === 0 ? (
          <div role="alert">
            <Callout tone="bad">{message}</Callout>
          </div>
        ) : null}
        {warning ? (
          <Callout
            tone="warn"
            action={
              <Button size="sm" iconEnd={ArrowUpRight} href={`/gestion/personas?search=${encodeURIComponent(cells.name)}`} target="_blank">
                Buscar ese nombre en Colaboradores
              </Button>
            }
          >
            {warning}
          </Callout>
        ) : null}
        <TextField label="Nombre completo" autoCapitalize="words" maxLength={120} {...field("name")} />
        <Grid min={240} gap={5}>
          <TextField label="Celular" type="tel" inputMode="tel" optional maxLength={40} {...field("phone")} />
          <TextField label="Número de empleado" autoCapitalize="characters" optional maxLength={40} {...field("employeeCode")} />
          <TextField label="Correo" type="email" inputMode="email" optional {...field("email")} />
          <SelectField
            label="Servicio"
            optional
            empty="Sin servicio"
            options={[
              ...(cells.service && !known ? [{ value: cells.service, label: `${cells.service}, como viene en la lista` }] : []),
              ...services.map(serviceLabel).map((label) => ({ value: label, label: shortLabel(label) }))
            ]}
            error={fields.service}
            {...form.field("service")}
          />
          <TextField label="Puesto" optional maxLength={80} {...field("position")} />
          <TextField label="Fecha de ingreso" hint="Día, mes y año: 31/01/2026." optional maxLength={40} {...field("hiredAt")} />
        </Grid>
        <Problem of={review.problem} />
      </Stack>
    </Dialog>
  );
}
