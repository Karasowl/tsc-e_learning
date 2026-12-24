"use client";

/** Barra para guardar la lista, y la pregunta que dice a cuántos y qué va a pasar con ellos. */
import type { ApiProblem } from "@/lib/api";
import { listText, plural } from "@/lib/format";
import { Button, confirmAction, Stack } from "@/ui";
import type { Reviewed } from "./import-draft";
import styles from "./import.module.css";

function countOf(rows: Reviewed[]) {
  const count = (result: Reviewed["result"]) => rows.filter((row) => row.result === result).length;
  const [created, updated, failed] = [count("CREATED"), count("UPDATED"), count("FAILED")];
  return { created, updated, failed, ready: created + updated, button: `Guardar a ${plural(created + updated, "persona", "personas")}` };
}

export function askToSave(rows: Reviewed[], newServices: string[]): Promise<boolean> {
  const { created, updated, failed, ready, button } = countOf(rows);
  const warned = rows.filter((row) => row.warning).map((row) => row.name);
  const points = [
    created > 0 && `${plural(created, "persona nueva, con los cursos que le tocan", "personas nuevas, con los cursos que les tocan")}.`,
    updated > 0 && `${plural(updated, "persona que ya tiene cuenta y le cambian", "personas que ya tienen cuenta y les cambian")} sus datos.`,
    newServices.length > 0 && `${plural(newServices.length, "servicio nuevo", "servicios nuevos")}: ${listText(newServices, 4)}.`,
    failed > 0 && `${plural(failed, "renglón por corregir no se guarda", "renglones por corregir no se guardan")}. Los puedes corregir después.`,
    warned.length > 0 && `Fíjate en ${listText(warned)}: ya hay alguien con ese nombre.`
  ].filter((point) => point !== false);
  return confirmAction({
    title: `¿Guardar a ${plural(ready, "persona", "personas")}?`,
    body: (
      <Stack gap={3}>
        <ul className={styles.points}>
          {points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        {created > 0 ? <p>A nadie le llega nada todavía. Al terminar, tú le mandas su enlace a cada quien.</p> : null}
      </Stack>
    ),
    confirm: button
  });
}

export function ImportSaveBar({
  rows,
  busy,
  checking,
  problem,
  lost,
  onSave,
  onCheck
}: {
  rows: Reviewed[];
  busy: boolean;
  /** Se está revisando la lista: lo de antes ya no vale. */
  checking: boolean;
  problem: ApiProblem | null;
  /** Se cortó al guardar y no se sabe si alcanzó a entrar: primero se vuelve a revisar. */
  lost: boolean;
  onSave: () => Promise<void>;
  onCheck: () => void;
}) {
  const { failed, ready, button } = countOf(rows);
  return (
    <div className={styles.bar} role="region" aria-label="Guardar la lista" data-pinned>
      <span>
        <strong>
          {ready > 0 ? plural(ready, "persona lista", "personas listas") : failed > 0 ? "Nada listo para guardar" : "Todos ya están al día"}
        </strong>
        {failed > 0 ? <small>{failed} por corregir</small> : null}
        {problem ? (
          <small role="alert">{lost ? "Se cortó al guardar y puede que ya hayan entrado. Revisa otra vez para saberlo." : problem.message}</small>
        ) : null}
      </span>
      {lost ? (
        <Button variant="primary" busy={checking} onClick={onCheck}>
          Revisar otra vez
        </Button>
      ) : ready > 0 || failed > 0 ? (
        <Button variant="primary" busy={busy} disabled={checking || ready === 0} onClick={() => void onSave()}>
          {ready > 0 ? button : "Guardar"}
        </Button>
      ) : (
        <Button href="/gestion/personas?status=INVITED">Ver quién falta de activar</Button>
      )}
    </div>
  );
}
