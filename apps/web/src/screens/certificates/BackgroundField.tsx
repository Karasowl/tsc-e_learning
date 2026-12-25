"use client";

/** El fondo de la hoja. Se sube tal cual, sin achicarlo, porque es para imprenta. */
import { useState } from "react";
import { ImageUp, X } from "lucide-react";
import { fileUrl, upload } from "@/lib/api";
import { useAction } from "@/lib/data";
import { sizeText } from "@/lib/format";
import { Button, Field, FileButton, FileDrop, Stack, toast } from "@/ui";
import styles from "./design.module.css";

const TYPES = "image/jpeg,image/png";
const MAX_BYTES = 5 * 1024 * 1024;

export type Background = { backgroundAssetId: string | null; backgroundUrl: string | null };

export function BackgroundField({ value, onChange, error }: { value: Background; onChange: (next: Background) => void; error: string | undefined }) {
  const [refused, setRefused] = useState<string>();
  const [progress, setProgress] = useState(0);
  const send = useAction(
    (file: File) => upload<{ backgroundAssetId: string; url: string }>("/certificate-templates/background", file, { onProgress: setProgress }),
    {
      inline: true,
      onDone: ({ backgroundAssetId, url }) => {
        onChange({ backgroundAssetId, backgroundUrl: url });
        toast.ok("Fondo listo. Revisa la muestra.");
      }
    }
  );
  const pick = ([file]: File[]) => {
    if (!file) {
      return;
    }
    send.clear();
    setProgress(0);
    // Lo que se sabe sin subirlo se dice de una vez.
    const wrong = !TYPES.includes(file.type) || !file.type ? "El fondo tiene que ser una imagen JPG o PNG." : file.size > MAX_BYTES ? `Pesa ${sizeText(file.size)} y puede pesar hasta 5 MB.` : undefined;
    setRefused(wrong);
    if (!wrong) {
      void send.run(file);
    }
  };
  const button = { accept: TYPES, onFiles: pick, busy: send.busy, icon: ImageUp };
  return (
    <Field
      group
      optional
      label="Fondo"
      hint="Un JPG o PNG acostado, de 1500 a 4000 píxeles de ancho y hasta 5 MB. Que traiga solo el adorno: los textos, el código y las firmas los pone la hoja."
      error={refused ?? send.fields.file ?? send.problem?.message ?? error}
    >
      {() =>
        value.backgroundUrl ? (
          <div className={styles.background}>
            <img className={styles.thumb} src={fileUrl(value.backgroundUrl)} alt="Fondo de la hoja" />
            <Stack gap={2}>
              <FileButton {...button} size="sm">
                {send.busy ? `Subiendo ${progress}%` : "Cambiar"}
              </FileButton>
              <Button size="sm" variant="quiet" icon={X} onClick={() => onChange({ backgroundAssetId: null, backgroundUrl: null })}>
                Quitar
              </Button>
            </Stack>
          </div>
        ) : (
          <FileDrop {...button} hint="Sin fondo propio sale el de TSC.">
            {send.busy ? `Subiendo ${progress}%` : "Subir fondo"}
          </FileDrop>
        )
      }
    </Field>
  );
}
