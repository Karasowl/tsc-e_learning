"use client";

/** Qué lleva el reporte. Lo delicado va aparte, y encenderlo pide leer antes por qué cuidarlo. */
import { ListChecks, TriangleAlert } from "lucide-react";
import type { ClientReportOptions } from "@/lib/contract";
import { Card, confirmAction, Section, Switch, type Question } from "@/ui";
import styles from "./clients.module.css";

export type ReportOption = keyof ClientReportOptions;

const BLOCKS: Array<{ key: ReportOption; label: string; hint: string }> = [
  { key: "summary", label: "Resumen", hint: "Porcentaje de cumplimiento, cuántas personas son y cuántas constancias se emitieron." },
  { key: "courses", label: "Avance por curso", hint: "Cuántos tienen al día cada curso y las consignas del lugar." },
  { key: "people", label: "Lista de colaboradores", hint: "Nombre y puesto de cada quien." },
  { key: "certificates", label: "Constancias con su folio", hint: "Curso, fecha y vigencia. Con el folio, el cliente las puede comprobar." },
  { key: "topics", label: "Temas", hint: "En cuáles responden mejor y cuáles se van a reforzar. Sin nombres." },
  { key: "sessions", label: "Capacitación en sitio", hint: "Fechas, temas, quién la dio y cuántos asistieron." }
];

const CARE: Partial<Record<ReportOption, Question>> = {
  scores: {
    title: "¿Incluir calificaciones?",
    body: "Quien sacó 80 ya está acreditado, pero junto a un 98 parece que va mal. Inclúyelas solo si el cliente las pidió.",
    confirm: "Incluir calificaciones"
  },
  pending: {
    title: "¿Incluir el seguimiento?",
    body:
      "El cliente va a ver cuántos reprobaron o se pasaron de su plazo, aunque no lleve nombres. " +
      "Revisa antes que cada caso ya tenga una fecha para resolverse.",
    confirm: "Incluir seguimiento"
  },
  pendingNames: {
    title: "¿Incluir los nombres de quien va mal?",
    body:
      "Es información delicada de tu gente. El cliente puede pedir que cambies a alguien que solo necesita un refuerzo. " +
      "Inclúyelos solo si de verdad le hacen falta.",
    confirm: "Incluir nombres"
  }
};

type Props = { value: ClientReportOptions; onChange: (next: ClientReportOptions, turned: ReportOption, on: boolean) => void };

export function ReportOptions({ value, onChange }: Props) {
  const turn = async (key: ReportOption, on: boolean) => {
    const question = CARE[key];
    if (on && question && !(await confirmAction(question))) {
      return;
    }
    // Al apagar la lista o el seguimiento también se apagan los nombres: para volver a verlos hay que decidirlo otra vez.
    const names = !on && (key === "people" || key === "pending") ? { pendingNames: false } : {};
    onChange({ ...value, ...names, [key]: on }, key, on);
  };
  const toggle = (key: ReportOption, label: string, hint: string, blocked = false) => (
    <li key={key}>
      <Switch label={label} hint={hint} checked={value[key] && !blocked} disabled={blocked} onChange={(on) => void turn(key, on)} />
    </li>
  );
  return (
    <>
      <Section title="Qué lleva" icon={ListChecks}>
        <Card>
          <ul className={styles.switches}>
            {BLOCKS.map(({ key, label, hint }) =>
              key === "certificates" && !value.people
                ? toggle(key, label, "Salen junto a cada persona. Enciende la lista de colaboradores para incluirlas.", true)
                : toggle(key, label, hint)
            )}
          </ul>
        </Card>
      </Section>
      <Section title="Piénsalo antes de incluirlo" icon={TriangleAlert} lead="De costumbre no va. Lo que esté apagado no aparece en ningún lado.">
        <Card>
          <ul className={styles.switches}>
            {toggle("scores", "Calificaciones", "El promedio de cada curso y de cada persona.")}
            {toggle("pending", "Seguimiento", "Los casos por reforzar o fuera de plazo, cada uno con lo que sigue.")}
            {value.pending
              ? value.people
                ? toggle("pendingNames", "Nombres en el seguimiento", "De quién es cada caso, y cuántos de sus cursos tiene al día cada colaborador.")
                : toggle("pendingNames", "Nombres en el seguimiento", "Enciende la lista de colaboradores para poder incluirlos.", true)
              : null}
          </ul>
        </Card>
      </Section>
    </>
  );
}
