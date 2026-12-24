/** Acaba de entrar y todavía no tiene cursos: qué va a pasar y qué puede hacer mientras. */
import { Award, BookOpen, ClipboardList, type LucideIcon } from "lucide-react";
import { Button, Card, IconTile } from "@/ui";
import styles from "./home.module.css";

const STEPS: Array<[LucideIcon, string, string]> = [
  [ClipboardList, "Te asignan tus cursos", "Los de tu puesto y los del servicio donde trabajas. Te avisamos en cuanto estén aquí."],
  [BookOpen, "Los estudias en tu teléfono", "Una clase a la vez y a tu ritmo. Aunque se vaya la señal, puedes seguir."],
  [Award, "Presentas tu examen", "Al aprobar recibes tu constancia en ese momento."]
];

export const Welcome = () => (
  <Card roomy>
    <div className={styles.welcome}>
      <h2>Te damos la bienvenida</h2>
      <p>Todavía no tienes cursos. Así va a ser tu capacitación en TSC.</p>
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
      <p>Mientras llegan, revisa que tu nombre esté bien escrito. Así va a salir en tus constancias.</p>
      <Button variant="primary" size="lg" wide href="/perfil">
        Revisar mis datos
      </Button>
    </div>
  </Card>
);
