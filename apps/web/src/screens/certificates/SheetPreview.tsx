"use client";

/** La hoja como va a salir. Donde el navegador no enseña PDF dentro de la página, se abre aparte. */
import { ExternalLink, FileText } from "lucide-react";
import { Bones, Button, cx, Problem } from "@/ui";
import styles from "./design.module.css";
import type { Sample } from "./useSample";

/** Los teléfonos Android no enseñan un PDF dentro de la página. */
const showsPdf = () => navigator.pdfViewerEnabled;

export function SheetPreview({ of: { url, problem, working }, children }: { of: Sample; /** Qué falta para poder enseñarla. */ children?: string | undefined }) {
  // Lo que hay que corregir en un campo ya sale junto a él.
  const failed = problem && Object.keys(problem.fields).length === 0;
  const note = children ?? (problem ? "Corrige lo que está marcado para ver la muestra." : null);
  return (
    <section className={styles.preview} aria-label="Muestra">
      {failed ? (
        <Problem of={problem} />
      ) : note ? (
        <p className={styles.missing}>{note}</p>
      ) : !url ? (
        <Bones rows={1} height={240} />
      ) : showsPdf() ? (
        <iframe className={cx(styles.sheet, working && styles.working)} title="Muestra de la constancia" src={`${url}#toolbar=0&navpanes=0&view=Fit`} />
      ) : (
        <div className={styles.missing}>
          <FileText aria-hidden />
          <span>La muestra es una hoja completa, con una persona inventada y las firmas de hoy.</span>
        </div>
      )}
      {url && !failed && !note ? (
        <div className={styles.under}>
          <Button size="sm" icon={ExternalLink} href={url} target="_blank" busy={working}>
            {showsPdf() ? "Abrir en grande" : "Ver la muestra"}
          </Button>
          <span role="status">{working ? "Actualizando la muestra…" : ""}</span>
        </div>
      ) : null}
    </section>
  );
}
