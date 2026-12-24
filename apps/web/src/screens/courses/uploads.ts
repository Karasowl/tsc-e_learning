"use client";

import { useCallback, useState } from "react";
import { fileUrl, upload } from "@/lib/api";
import type { FileLink } from "@/lib/contract";
import { useLeaveGuard } from "@/lib/router";
import { confirmAction, shrinkImage } from "@/ui";

/** Sube una imagen que se pegó o se escogió dentro de un texto y regresa su dirección. */
export async function uploadInline(courseId: string, file: File): Promise<string> {
  const link = await upload<FileLink>("/assets", await shrinkImage(file), { fields: { purpose: "inline", courseId } });
  return fileUrl(link.url);
}

export type Track = <T>(work: Promise<T>) => Promise<T>;

/** Mientras algo se sube, salir de la pantalla lo cancelaría: antes pregunta. */
export function useUploading(): Track {
  const [count, setCount] = useState(0);
  useLeaveGuard(count > 0, () =>
    confirmAction({
      title: "¿Salir y cancelar la subida?",
      body: "Todavía se está subiendo un archivo. Si sales, hay que subirlo otra vez.",
      confirm: "Salir y cancelar",
      cancel: "Seguir aquí",
      danger: true
    })
  );
  return useCallback(async (work) => {
    setCount((now) => now + 1);
    try {
      return await work;
    } finally {
      setCount((now) => now - 1);
    }
  }, []);
}
