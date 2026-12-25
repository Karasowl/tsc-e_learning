"use client";

/** Los avisos que suenan aunque la app esté cerrada: si se puede aquí, cuáles sí y cuáles no. */
import { useState, type ReactNode } from "react";
import { Bell, BellOff, BellRing, ChevronDown, Smartphone, type LucideIcon } from "lucide-react";
import { api } from "@/lib/api";
import type { Me, NoticeKind, NoticePrefs } from "@/lib/contract";
import { useAction, useApi } from "@/lib/data";
import { useAutosave, useForm } from "@/lib/form";
import { listText } from "@/lib/format";
import { useInstall } from "@/lib/install";
import { checkPush, disablePush, usePush, type PushState } from "@/lib/push";
import { isStaff, useMe } from "@/lib/session";
import { Bones, Button, Buttons, Card, cx, IconTile, Loaded, SaveState, Section, Switch, toast, type TileTone } from "@/ui";
import { useHere } from "./here";
import { useInstallGuide } from "./InstallGuide";
import { useEnablePush } from "./useEnablePush";
import styles from "./profile.module.css";

export function ProfileNotices() {
  const state = usePush();
  const prefs = useApi<NoticePrefs>("/me/notice-prefs");
  return (
    <Section title="Avisos" icon={Bell}>
      <Card flush>
        <PushStatus state={state} />
        <div className={styles.preferences}>
          <Loaded of={prefs} loading={<Bones rows={1} height={44} />}>
            {(saved) => <Preferences saved={saved} onSaved={prefs.set} />}
          </Loaded>
        </div>
      </Card>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// En este aparato
// ---------------------------------------------------------------------------

function PushStatus({ state }: { state: PushState }) {
  const here = useHere();
  const inApp = useInstall().state === "installed";
  const guide = useInstallGuide();
  const enable = useEnablePush();
  const disable = useAction(disablePush, { ok: `Avisos apagados en ${here}.` });
  const test = useAction(() => api.post<{ sent: number }>("/push/test"), {
    ok: ({ sent }) => (sent > 0 ? "Te mandamos uno de prueba. Debe sonar en unos segundos." : null),
    onDone: ({ sent }) => {
      if (sent === 0) {
        toast.info("No salió ninguno. Apaga los avisos y enciéndelos otra vez.");
      }
    }
  });
  const recheck = useAction(checkPush, {
    onDone: () => {
      if (Notification.permission === "denied") {
        toast.info("Todavía están bloqueados. Sigue el paso y vuelve a tocar el botón.");
      }
    }
  });
  const looks: Record<PushState, { icon: LucideIcon; tone: TileTone; title: string; text: string; action?: ReactNode }> = {
    checking: { icon: Bell, tone: "neutral", title: "Revisando…", text: `Viendo cómo están los avisos en ${here}.` },
    on: {
      icon: BellRing,
      tone: "ok",
      title: `Encendidos en ${here}`,
      text: "Suenan aunque tengas la app cerrada.",
      action: (
        <>
          <Button busy={test.busy} onClick={() => void test.run()}>
            Probar
          </Button>
          <Button variant="quiet" busy={disable.busy} onClick={() => void disable.run()}>
            Apagar
          </Button>
        </>
      )
    },
    off: {
      icon: BellOff,
      tone: "neutral",
      title: `Apagados en ${here}`,
      text: "Enciéndelos para enterarte de lo importante aunque tengas la app cerrada.",
      action: (
        <Button variant="primary" icon={BellRing} busy={enable.busy} onClick={() => void enable.run()}>
          Encender avisos
        </Button>
      )
    },
    blocked: {
      icon: BellOff,
      tone: "warn",
      title: `Están bloqueados en ${here}`,
      text: inApp
        ? "Abre los ajustes de tu teléfono, busca la app Capacita y permite sus notificaciones."
        : "Toca el icono que está a la izquierda de la dirección, busca Notificaciones y permítelas.",
      action: (
        <Button busy={recheck.busy} onClick={() => void recheck.run()}>
          Ya los permití
        </Button>
      )
    },
    install: {
      icon: Smartphone,
      tone: "info",
      title: "Primero instala la app",
      text: "En iPhone los avisos solo suenan con la app en tu pantalla de inicio. Después ábrela desde ahí y enciéndelos.",
      action: <Button onClick={guide.start}>Ver cómo se instala</Button>
    },
    shared: {
      icon: Smartphone,
      tone: "neutral",
      title: `En ${here} no suenan`,
      text: "Aquí entran varias personas y le llegarían a alguien más. Los tuyos siempre están en Avisos."
    },
    unavailable: {
      icon: BellOff,
      tone: "neutral",
      title: `En ${here} no pueden sonar`,
      text: "Este navegador no los recibe o TSC todavía no los activa. Los tuyos siempre están en Avisos."
    }
  };
  const { icon, tone, title, text, action } = looks[state];
  return (
    <div className={styles.push}>
      <IconTile icon={icon} tone={tone} />
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
        {action ? <Buttons>{action}</Buttons> : null}
      </div>
      {guide.guide}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cuáles
// ---------------------------------------------------------------------------

const KINDS: Array<{ kind: NoticeKind; label: string; learner?: string; staff?: string }> = [
  { kind: "ENROLLMENT", label: "Cursos nuevos", learner: "Cuando te asignan uno o ya puedes presentar su examen." },
  {
    kind: "DEADLINE",
    label: "Plazos",
    learner: "Cuando se acerca o se pasa la fecha de un curso tuyo.",
    staff: "Cuando un colaborador se pasa de su fecha."
  },
  { kind: "EXAM", label: "Exámenes", learner: "Tu resultado si se acabó el tiempo, y cuando ya puedes repetirlo." },
  {
    kind: "REINFORCEMENT",
    label: "Refuerzos",
    learner: "Qué día y con quién te toca.",
    staff: "Cuando un colaborador reprueba o te toca reforzarlo."
  },
  { kind: "SESSION", label: "Capacitación en sitio", learner: "Cuando se programa, cambia o se cancela." },
  {
    kind: "CERTIFICATE",
    label: "Constancias",
    learner: "Cuando recibes una, está por vencer o deja de valer.",
    staff: "Cuando a un colaborador se le va a vencer."
  },
  { kind: "SYSTEM", label: "Cursos en revisión", staff: "Cuando uno espera revisión, se publica o se regresa." },
  { kind: "ANNOUNCEMENT", label: "Anuncios", learner: "Lo que TSC les dice a todos, a tu curso o a tu servicio.", staff: "" }
];

/** Solo los que de verdad le pueden llegar. */
function kindsOf(me: Me): Array<{ kind: NoticeKind; label: string; hint: string }> {
  return KINDS.flatMap(({ kind, label, learner, staff }) => {
    const reasons = [me.learns ? learner : undefined, isStaff(me) ? staff : undefined].filter((text) => text !== undefined);
    return reasons.length > 0 ? [{ kind, label, hint: reasons.filter(Boolean).join(" ") }] : [];
  });
}

function soundText(kinds: ReturnType<typeof kindsOf>, muted: NoticeKind[]): string {
  const off = kinds.filter(({ kind }) => muted.includes(kind));
  if (off.length === 0) {
    return "Todos";
  }
  if (off.length === kinds.length) {
    return "Ninguno";
  }
  return off.length <= 2 ? `Todos menos ${listText(off.map(({ label }) => label))}` : `${kinds.length - off.length} de ${kinds.length}`;
}

function Preferences({ saved, onSaved }: { saved: NoticePrefs; onSaved: (next: NoticePrefs) => void }) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const form = useForm(saved);
  const { mutedKinds, email } = form.values;
  const saving = useAutosave(form, async (changes) => onSaved(await api.put<NoticePrefs>("/me/notice-prefs", { ...form.values, ...changes })), {
    wait: 500
  });
  const change = (patch: Partial<NoticePrefs>) => {
    setTouched(true);
    form.set(patch);
  };
  const kinds = kindsOf(me);
  return (
    <>
      <button type="button" className={cx(styles.which, open && styles.open)} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <strong>Cuáles suenan</strong>
          <small>{soundText(kinds, mutedKinds)}</small>
        </span>
        <ChevronDown aria-hidden />
      </button>
      {open ? (
        <div className={styles.kinds} role="group" aria-label="Cuáles suenan">
          {kinds.map(({ kind, label, hint }) => (
            <Switch
              key={kind}
              label={label}
              hint={hint}
              checked={!mutedKinds.includes(kind)}
              onChange={(on) => change({ mutedKinds: on ? mutedKinds.filter((other) => other !== kind) : [...mutedKinds, kind] })}
            />
          ))}
          <p className={styles.note}>Los que apagues no suenan, pero los sigues viendo en Avisos.</p>
        </div>
      ) : null}
      {me.learns && me.email ? (
        <div className={styles.mail}>
          <Switch
            label="También por correo"
            hint="Cursos nuevos, plazos, resultados y constancias."
            checked={email}
            onChange={(on) => change({ email: on })}
          />
        </div>
      ) : null}
      {touched ? (
        <div className={styles.saving}>
          <SaveState of={saving} />
        </div>
      ) : null}
    </>
  );
}
