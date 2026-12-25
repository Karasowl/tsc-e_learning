"use client";

/**
 * El puesto que alguien cubre en un servicio. Los cursos de un servicio pueden ir por puesto,
 * así que se ofrecen los que ahí ya se usan, para escribirlo igual.
 */
import type { ServiceDetail } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { Chips, Stack, TextField } from "@/ui";

export function PositionField({
  serviceId,
  usual,
  value,
  onChange,
  error
}: {
  serviceId: string;
  /** Su puesto de siempre: el que vale si se deja vacío. */
  usual: string | null;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
}) {
  const service = useApi<ServiceDetail>(`/services/${serviceId}`);
  const used = [
    ...(service.data?.courses.flatMap((item) => item.positions) ?? []),
    ...(service.data?.peopleList.map((person) => person.position ?? "") ?? [])
  ];
  const known = [...new Set(used.map((name) => name.trim()).filter(Boolean))].slice(0, 8);
  return (
    <Stack gap={2}>
      <TextField
        label="Puesto en ese servicio"
        hint={usual ? `Solo si ahí cubre uno distinto. Vacío quiere decir ${usual}.` : "Qué cubre ahí. De eso dependen algunos cursos del servicio."}
        optional
        maxLength={80}
        value={value}
        onChange={onChange}
        error={error}
      />
      {known.length > 0 ? (
        <Chips
          label="Puestos que ya hay en ese servicio"
          hideLabel
          single
          value={known.filter((name) => name === value)}
          onChange={([name]) => onChange(name === value ? "" : (name ?? ""))}
          options={known.map((name) => ({ value: name, label: name }))}
        />
      ) : null}
    </Stack>
  );
}
