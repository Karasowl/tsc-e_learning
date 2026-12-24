"use client";

/** Lo que se queda en este aparato: cómo se ve la app y tenerla instalada. */
import { Moon, SlidersHorizontal, Sun } from "lucide-react";
import { setLook, useLook, type TextSize, type Theme } from "@/lib/theme";
import { Card, List, ListItem, Section, Segments } from "@/ui";
import { useHere } from "./here";
import { useInstallGuide } from "./InstallGuide";
import styles from "./profile.module.css";

const THEMES = [
  { key: "dark", label: "Oscuro", icon: Moon },
  { key: "light", label: "Claro", icon: Sun }
] satisfies Array<{ key: Theme; label: string; icon: typeof Moon }>;
const SIZES = [
  { key: "normal", label: "Normal" },
  { key: "large", label: "Grande" },
  { key: "xlarge", label: "Más grande" }
] satisfies Array<{ key: TextSize; label: string }>;

export function ProfileDevice() {
  const look = useLook();
  const here = useHere();
  const { state, start, guide } = useInstallGuide();
  return (
    <Section title={`En ${here}`} icon={SlidersHorizontal}>
      <Card flush>
        <List>
          <li className={styles.setting}>
            <strong>Fondo</strong>
            <Segments label="Fondo" items={THEMES} value={look.theme} onChange={(theme) => setLook({ theme })} />
          </li>
          <li className={styles.setting}>
            <strong>Letra</strong>
            <Segments label="Tamaño de letra" items={SIZES} value={look.text} onChange={(text) => setLook({ text })} />
          </li>
          {state === "installed" ? null : (
            <ListItem
              title={state === "inside" ? "Abrir en tu navegador" : "Instalar la app"}
              detail={state === "inside" ? "Aquí adentro tu sesión se pierde al cerrar." : "Abre más rápido, a pantalla completa y sin buscarla."}
              onClick={start}
            />
          )}
        </List>
      </Card>
      {guide}
    </Section>
  );
}
