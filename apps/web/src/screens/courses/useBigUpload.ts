"use client";

import { useEffect, useRef, useState } from "react";
import { ApiProblem, uploadLarge } from "@/lib/api";
import type { FileLink } from "@/lib/contract";
import type { Track } from "./uploads";
import type { Upload } from "./UploadProgress";

type Target = {
  courseId?: string;
  lessonId?: string;
  /** Lo que sigue en cuanto termina de subir. */
  place?: (link: FileLink) => Promise<unknown>;
};

/** Sube un archivo pesado enseñando cómo va. Si la persona lo cancela, termina sin error. */
export function useBigUpload(track: Track) {
  const [upload, setUpload] = useState<Upload | null>(null);
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);

  const send = async (file: File, { place, ...target }: Target, label = file.name): Promise<void> => {
    const { signal } = (control.current = new AbortController());
    const update = (patch: Partial<Upload>) => setUpload((now) => now && { ...now, ...patch });
    const work = async () => {
      const link = await uploadLarge(file, {
        ...target,
        signal,
        onProgress: (percent) => update({ percent }),
        onWaiting: (waiting) => update({ waiting })
      });
      if (place) {
        await insist(() => place(link), signal, () => update({ waiting: true }));
      }
    };
    setUpload({ label, percent: 0, waiting: false });
    try {
      await track(work());
    } catch (error) {
      if (!(error instanceof ApiProblem && error.code === "CANCELLED")) {
        throw error;
      }
    } finally {
      setUpload(null);
    }
  };
  return { upload, send, cancel: () => control.current?.abort() };
}

/** Ya subió: perder la señal justo aquí no obliga a subirlo otra vez. */
async function insist(work: () => Promise<unknown>, signal: AbortSignal, onWaiting: () => void): Promise<void> {
  while (!signal.aborted) {
    try {
      await work();
      return;
    } catch (error) {
      if (!(error instanceof ApiProblem && error.offline)) {
        throw error;
      }
      onWaiting();
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}
