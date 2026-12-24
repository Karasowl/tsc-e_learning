"use client";

import type { ServiceRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { SuggestField, unique } from "../clients/pieces";

/** Las que TSC confirmó. Se puede escribir otra. */
const LINES = ["Protección ejecutiva", "Custodia de mercancía", "Seguridad intramuros"];

/** A qué tipo de servicio ayuda un curso, con los mismos nombres que ya usan los servicios. */
export function ServiceLineField(props: { value: string; onChange: (value: string) => void; error?: string | undefined }) {
  const services = useApi<ServiceRow[]>("/services");
  return (
    <SuggestField
      {...props}
      label="Tipo de servicio"
      hint="Si es para uno en especial. Así se encuentra más rápido."
      maxLength={120}
      options={unique([...LINES, ...(services.data ?? []).map((service) => service.serviceLine)])}
    />
  );
}
