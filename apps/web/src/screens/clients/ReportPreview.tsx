"use client";

import { useEffect, useRef, type Ref } from "react";
import { Eye } from "lucide-react";
import { Bones, Callout, Empty, ErrorState, Refreshing, Section, Stack } from "@/ui";
import { ReportSheet, type SheetPart } from "./ReportSheet";
import { needsFix, type Preview } from "./usePreview";
import styles from "./clients.module.css";

/** El último apartado que se encendió. Cada vez es un objeto nuevo, aunque sea el mismo apartado. */
export type Turned = { part: SheetPart };

/**
 * La hoja como va a quedar, con los avisos para quien la prepara encima. En pantallas anchas va
 * a un lado y se desplaza sola: al encender algo, se mueve hasta donde salió.
 */
export function ReportPreview({
  preview,
  missing,
  turned,
  ref
}: {
  preview: Preview;
  missing: string | null;
  turned: Turned | null;
  ref: Ref<HTMLDivElement>;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const attended = useRef(turned);
  const { data, refreshing } = preview;
  useEffect(() => {
    const box = scroller.current;
    if (!data || refreshing || !box || attended.current === turned) {
      return;
    }
    attended.current = turned;
    const block = turned && box.querySelector(`[data-part="${turned.part}"]`);
    // Si no salió es porque no hay nada que contar, y el motivo está arriba, en los avisos.
    const top = block ? box.scrollTop + block.getBoundingClientRect().top - box.getBoundingClientRect().top - 16 : 0;
    box.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [data, refreshing, turned]);

  return (
    <div ref={ref} className={styles.preview}>
      <Section title="Así lo va a ver el cliente" icon={Eye}>
        <div ref={scroller} className={styles.scroller} role="region" aria-label="Vista previa" tabIndex={0}>
          {missing ? (
            <Empty icon={Eye} title={missing}>
              Aquí vas a ver el reporte tal como le va a llegar, y va a cambiar con lo que enciendas o apagues.
            </Empty>
          ) : data ? (
            <Stack>
              {data.warnings.length > 0 ? (
                <Callout tone="warn" title="Revisa esto antes de mandarlo. Solo lo ves tú.">
                  <ul className={styles.warnings}>
                    {data.warnings.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                </Callout>
              ) : null}
              <Refreshing on={refreshing}>
                <ReportSheet data={data} />
              </Refreshing>
            </Stack>
          ) : preview.problem && needsFix(preview.problem) ? (
            <Empty icon={Eye} title={preview.problem.message.replace(/\.$/, "")}>
              Corrige lo que está marcado para ver cómo queda.
            </Empty>
          ) : preview.problem ? (
            <ErrorState problem={preview.problem} onRetry={() => void preview.reload()} busy={refreshing} />
          ) : (
            <Bones rows={3} height={160} />
          )}
        </div>
      </Section>
    </div>
  );
}
