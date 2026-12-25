/** Todavía no tiene ninguna: cómo se ganan, y su nombre en el papel que le va a tocar. */
import { Award, BookOpen, ClipboardCheck, type LucideIcon } from "lucide-react";
import { useMe } from "@/lib/session";
import { Button, Card, IconTile, Section } from "@/ui";
import { Paper } from "./Diploma";
import styles from "./certificates.module.css";

const STEPS: Array<[LucideIcon, string, string]> = [
  [BookOpen, "Termina las clases", "A tu paso, desde tu teléfono."],
  [ClipboardCheck, "Aprueba el examen", "Si no alcanzas el mínimo, repasas y lo vuelves a presentar."],
  [Award, "Recibe tu constancia", "Sale sola, firmada por TSC y con un código QR para comprobarla."]
];

export function HowToEarn() {
  const { name } = useMe();
  return (
    <Section title="Aquí va a salir la primera" lead="Te ganas una con cada curso que acreditas.">
      <Card roomy className={styles.earn ?? ""}>
        <div className={styles.sample} aria-hidden>
          <Paper title="Tu primer curso" name={name} />
        </div>
        <div className={styles.steps}>
          <ol>
            {STEPS.map(([icon, title, text]) => (
              <li key={title}>
                <IconTile icon={icon} tone="red" />
                <div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <Button variant="primary" size="lg" href="/cursos">
            Ver mis cursos
          </Button>
        </div>
      </Card>
    </Section>
  );
}
