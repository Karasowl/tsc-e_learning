"use client";

import { X } from "lucide-react";
import { Button, Meter, Row, Soft, Stack } from "@/ui";

export type Upload = { label: string; percent: number; waiting: boolean };

/** Cómo va un archivo que se está subiendo. Sin señal no se pierde: espera y sigue donde iba. */
export const UploadProgress = ({ of: { label, percent, waiting }, onCancel }: { of: Upload; onCancel: () => void }) => (
  <Stack gap={2}>
    <Meter label={label} ariaLabel={`Subiendo ${label}`} value={percent} />
    <Row between>
      <span role="status">
        <Soft>{waiting ? "Sin señal. Sigue solo cuando vuelva." : percent < 100 ? "Subiendo. Puedes seguir escribiendo." : "Ya casi. Lo estamos revisando."}</Soft>
      </span>
      <Button size="sm" variant="quiet" icon={X} onClick={onCancel}>
        Cancelar
      </Button>
    </Row>
  </Stack>
);
