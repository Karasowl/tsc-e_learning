"use client";

/**
 * Cómo poner la app en la pantalla de inicio. Donde el navegador deja, es un botón. Donde no
 * (iPhone, otros navegadores, o dentro de WhatsApp y Facebook), los pasos van dibujados.
 */
import { useState, type ReactNode } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  EllipsisVertical,
  ExternalLink,
  Globe,
  Layers2,
  MonitorDown,
  RotateCw,
  Share,
  SquarePlus,
  Star,
  type LucideIcon
} from "lucide-react";
import { copyText } from "@/lib/copy";
import { isIos, useInstall, type InstallState } from "@/lib/install";
import { Button, cx, Dialog } from "@/ui";
import styles from "./install.module.css";

type Step = { text: ReactNode; hint?: string; drawing?: ReactNode };

export function useInstallGuide() {
  const { state, install } = useInstall();
  const [open, setOpen] = useState(false);
  return {
    state,
    start: () => {
      if (state === "ready") {
        void install();
      } else {
        setOpen(true);
      }
    },
    guide: open && state !== "installed" && state !== "ready" ? <InstallGuide state={state} onClose={() => setOpen(false)} /> : null
  };
}

function InstallGuide({ state, onClose }: { state: Exclude<InstallState, "installed" | "ready">; onClose: () => void }) {
  const { title, lead, steps, end } = guideFor(state);
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      lead={lead}
      footer={
        <>
          {state === "inside" ? (
            <Button icon={Copy} onClick={() => void copyText(location.href, "Enlace copiado")}>
              Copiar enlace
            </Button>
          ) : null}
          <Button variant="primary" onClick={onClose}>
            Entendido
          </Button>
        </>
      }
    >
      <ol className={styles.steps}>
        {steps.map((step, index) => (
          <li key={index}>
            <p>
              {step.text}
              {step.hint ? <small>{step.hint}</small> : null}
            </p>
            {step.drawing}
          </li>
        ))}
      </ol>
      <p className={styles.end}>{end}</p>
    </Dialog>
  );
}

const isPhone = () => /Android|Mobile/.test(navigator.userAgent);

function guideFor(state: "ios" | "inside" | "manual"): { title: string; lead: string; steps: Step[]; end: string } {
  if (state === "inside") {
    return {
      title: "Ábrela en tu navegador",
      lead: "Estás viendo la plataforma dentro de otra app. Ahí no se puede instalar y tu sesión se pierde al cerrarla.",
      steps: [
        {
          text: <>Toca los {isIos() ? "tres puntos o el botón de compartir" : "tres puntos de arriba"}.</>,
          drawing: <TopBar target={EllipsisVertical} />
        },
        {
          text: (
            <>
              Escoge <b>Abrir en el navegador</b>.
            </>
          ),
          hint: isIos() ? "Puede decir Abrir en Safari." : "Puede decir Abrir en Chrome.",
          drawing: <Rows items={[["Copiar enlace", Copy], ["Abrir en el navegador", ExternalLink], ["Recargar", RotateCw]]} target={1} />
        }
      ],
      end: "¿No lo encuentras? Copia el enlace y pégalo en tu navegador."
    };
  }
  if (state === "ios") {
    return {
      title: "Pon la app en tu iPhone",
      lead: "Queda en tu pantalla de inicio, abre a pantalla completa y puede avisarte de tus cursos.",
      steps: [
        {
          text: (
            <>
              Toca el botón <b>Compartir</b>.
            </>
          ),
          hint: "Es un cuadro con una flecha hacia arriba. Si no lo ves, toca antes los tres puntos.",
          drawing: <BottomBar />
        },
        {
          text: (
            <>
              Baja por la lista y escoge <b>Agregar a inicio</b>.
            </>
          ),
          drawing: <Rows items={[["Copiar", Copy], ["Agregar a favoritos", Star], ["Agregar a inicio", SquarePlus]]} target={2} />
        },
        {
          text: (
            <>
              Toca <b>Agregar</b>, arriba a la derecha.
            </>
          ),
          drawing: <AddSheet />
        }
      ],
      end: "Ábrela desde tu pantalla de inicio. La primera vez te pide tu contraseña otra vez."
    };
  }
  return isPhone()
    ? {
        title: "Pon la app en tu teléfono",
        lead: "Queda junto a tus demás apps, abre a pantalla completa y puede avisarte de tus cursos.",
        steps: [
          { text: "Abre el menú de tu navegador.", hint: "Son tres puntos o tres rayas.", drawing: <TopBar target={EllipsisVertical} /> },
          {
            text: (
              <>
                Escoge <b>Instalar app</b>.
              </>
            ),
            hint: "En algunos teléfonos dice Agregar a pantalla de inicio.",
            drawing: <Rows items={[["Favoritos", Star], ["Instalar app", SquarePlus], ["Compartir", Share]]} target={1} />
          }
        ],
        end: "Después ábrela desde tus apps y entra con tu cuenta."
      }
    : {
        title: "Pon la app en tu computadora",
        lead: "Abre en su propia ventana, sin buscarla entre las pestañas.",
        steps: [
          {
            text: "Busca el icono de instalar, a la derecha de la dirección.",
            hint: "Sale en Chrome y en Edge.",
            drawing: <TopBar target={MonitorDown} wide />
          },
          {
            text: (
              <>
                Toca <b>Instalar</b>.
              </>
            )
          }
        ],
        end: "Si tu navegador no lo tiene, puedes seguir usándola aquí como siempre."
      };
}

// ---------------------------------------------------------------------------
// Dibujos. Lo que dicen ya está en el texto de cada paso.
// ---------------------------------------------------------------------------

const Draw = ({ children, className }: { children: ReactNode; className?: string | undefined }) => (
  <div className={cx(styles.draw, className)} aria-hidden>
    {children}
  </div>
);

const Spot = ({ icon: Icon, on }: { icon: LucideIcon; on?: boolean }) => (
  <span className={cx(styles.spot, on && styles.on)}>
    <Icon />
  </span>
);

const BottomBar = () => (
  <Draw className={styles.bottom}>
    <Spot icon={ChevronLeft} />
    <Spot icon={ChevronRight} />
    <Spot icon={Share} on />
    <Spot icon={BookOpen} />
    <Spot icon={Layers2} />
  </Draw>
);

const TopBar = ({ target, wide }: { target: LucideIcon; wide?: boolean }) => (
  <Draw className={styles.top}>
    <span className={styles.address}>
      <Globe />
      {wide ? "La dirección de la plataforma" : "Dirección"}
    </span>
    <Spot icon={target} on />
  </Draw>
);

const Rows = ({ items, target }: { items: Array<[string, LucideIcon]>; target: number }) => (
  <Draw className={styles.rows}>
    {items.map(([label, Icon], index) => (
      <span key={label} className={cx(index === target && styles.on)}>
        {label}
        <Icon />
      </span>
    ))}
  </Draw>
);

const AddSheet = () => (
  <Draw className={styles.sheet}>
    <span className={styles.sheetTop}>
      <span>Cancelar</span>
      <span className={styles.on}>Agregar</span>
    </span>
    <span className={styles.app}>
      <img src="/icons/apple-touch-icon.png" alt="" width={44} height={44} />
      Capacita
    </span>
  </Draw>
);
