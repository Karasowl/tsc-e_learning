"use client";

/** Archivos: los documentos de un curso, y lo que la app arma para bajarse o mandarse (PDF y Excel). */
import { useRef, useState, type ReactNode } from "react";
import {
  Download as DownloadIcon,
  ExternalLink,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
  Share2,
  type LucideIcon
} from "lucide-react";
import { canShareFiles, download, fileUrl, saveFile, shareFile, type Download, type Query } from "@/lib/api";
import type { FileLink } from "@/lib/contract";
import { useAction } from "@/lib/data";
import { sizeText } from "@/lib/format";
import { Button, IconTile, toast, type TileTone } from "@/ui";
import styles from "./files.module.css";

const KINDS: Array<[RegExp, LucideIcon, string]> = [
  [/pdf/, FileText, "PDF"],
  [/sheet|excel|csv/, FileSpreadsheet, "Excel"],
  [/presentation|powerpoint/, Presentation, "Presentación"],
  [/word|document/, FileText, "Word"],
  [/^image/, FileImage, "Imagen"],
  [/^audio/, FileAudio, "Audio"],
  [/^video/, FileVideo, "Video"],
  [/zip|compressed/, FileArchive, "Archivo comprimido"]
];
const kindOf = (mimeType: string | null): [LucideIcon, string] => {
  const found = KINDS.find(([pattern]) => pattern.test(mimeType ?? ""));
  return found ? [found[1], found[2]] : [FileText, "Archivo"];
};

/**
 * Documentos en renglones. Se abren aparte para no perder la clase. `end` pone algo al
 * final de cada uno, por ejemplo el botón para quitarlo.
 */
export function Files({ files, end, tone = "neutral" }: { files: FileLink[]; end?: (file: FileLink) => ReactNode; tone?: TileTone }) {
  return (
    <ul className={styles.files}>
      {files.map((file) => {
        const [icon, kind] = kindOf(file.mimeType);
        return (
          <li key={file.id}>
            <a href={fileUrl(file.url)} target="_blank" rel="noopener noreferrer">
              <IconTile icon={icon} tone={tone} />
              <span>
                <strong>{file.title}</strong>
                <small>{[kind, sizeText(file.sizeBytes)].filter(Boolean).join(" · ")}</small>
              </span>
              <ExternalLink aria-hidden />
            </a>
            {end?.(file)}
          </li>
        );
      })}
    </ul>
  );
}

type FileRequest = {
  /** La ruta de la API que lo arma. */
  path: string;
  query?: Query;
  /** Cuando se pide con datos: `{ ids }`, por ejemplo. */
  body?: unknown;
  /** Nombre si la API no manda uno. */
  name?: string;
};
const fetchFile = ({ path, query, body, name }: FileRequest) =>
  download(path, {
    ...(query ? { query } : {}),
    ...(body === undefined ? {} : { method: "POST" as const, body }),
    ...(name ? { name } : {})
  });

type ButtonLook = {
  children: ReactNode;
  variant?: "primary" | "secondary" | "quiet";
  size?: "sm" | "md" | "lg";
  wide?: boolean;
  icon?: LucideIcon;
  disabled?: boolean;
};

/**
 * Baja un archivo y lo guarda.
 *
 *   <DownloadButton path="/reports/training/export.xlsx" query={filters}>Descargar en Excel</DownloadButton>
 */
export function DownloadButton({ children, variant, size, wide, icon = DownloadIcon, disabled, onDone, ...request }: FileRequest & ButtonLook & { onDone?: () => void }) {
  const get = useAction(() => fetchFile(request), {
    onDone: (file) => {
      saveFile(file);
      onDone?.();
    }
  });
  return (
    <Button variant={variant} size={size} wide={wide} icon={icon} disabled={disabled} busy={get.busy} onClick={() => void get.run()}>
      {children}
    </Button>
  );
}

/**
 * Manda un archivo directo a WhatsApp, correo u otra app del teléfono. No sale donde el
 * navegador no sabe hacerlo: ahí va solo el de bajar. `text` acompaña al archivo. `onDone`
 * corre cuando de verdad se mandó, no si la persona cerró el menú.
 */
export function ShareButton({
  children = "Compartir",
  text,
  variant,
  size,
  wide,
  icon = Share2,
  disabled,
  onDone,
  ...request
}: FileRequest & Partial<ButtonLook> & { text?: string; onDone?: () => void }) {
  const [can] = useState(canShareFiles);
  const ready = useRef<{ key: string; file: Download } | null>(null);
  const key = JSON.stringify(request);
  const share = useAction(async () => {
    const file = ready.current?.key === key ? ready.current.file : await fetchFile(request);
    ready.current = { key, file };
    const result = await shareFile(file, text);
    if (result === "BLOCKED") {
      toast.info("Ya está listo. Toca otra vez para mandarlo.");
    } else if (result === "SHARED") {
      onDone?.();
    }
  });
  return can ? (
    <Button variant={variant} size={size} wide={wide} icon={icon} disabled={disabled} busy={share.busy} onClick={() => void share.run()}>
      {children}
    </Button>
  ) : null;
}
