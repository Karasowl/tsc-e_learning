"use client";

/**
 * Ventanas encima de la pantalla. En el teléfono salen desde abajo.
 *
 *   <Dialog open={open} onClose={() => setOpen(false)} title="Asignar curso" footer={<Button ...>}>
 *   if (await confirmAction({ title: "¿Quitar a Luis del servicio?", confirm: "Quitar", danger: true })) { ... }
 *   const reason = await askText({ title: "¿Por qué se revoca?", label: "Motivo", confirm: "Revocar" });
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { useLeaveGuard, usePlace } from "@/lib/router";
import { Button, IconButton } from "./button";
import { cx } from "./cx";
import styles from "./dialog.module.css";
import { TextArea, TextField } from "./fields";
import { createStore } from "./store";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** Una frase debajo del título. */
  lead?: ReactNode;
  size?: "small" | "medium" | "large";
  children?: ReactNode;
  /** Botones de abajo. El principal va al final. */
  footer?: ReactNode;
  /** Hay algo escrito sin guardar: pregunta antes de cerrarse. */
  dirty?: boolean;
  /** Qué hace al enviar el formulario. Con esto, Enter guarda y el botón principal lleva type="submit". */
  onSubmit?: () => void;
};

export function Dialog({ open, ...rest }: DialogProps) {
  return open ? <OpenDialog {...rest} /> : null;
}

function OpenDialog({ onClose, title, lead, size = "medium", children, footer, dirty = false, onSubmit }: Omit<DialogProps, "open">) {
  const element = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const latest = useRef({ onClose, dirty });
  latest.current = { onClose, dirty };
  useLeaveGuard(dirty, confirmLeave, { onlyBack: true });

  const close = async () => {
    if (!latest.current.dirty || (await confirmLeave())) {
      latest.current.onClose();
    }
  };

  useEffect(() => {
    const dialog = element.current;
    if (!dialog) {
      return;
    }
    const before = document.activeElement;
    dialog.showModal();
    ignoreSecondTap();
    // El foco va a la ventana y no al botón de cerrar, para que se lea primero el título.
    (dialog.querySelector<HTMLElement>("[data-autofocus]") ?? dialog).focus();
    return () => {
      dialog.close();
      ignoreSecondTap();
      if (before instanceof HTMLElement && before.isConnected) {
        before.focus({ preventScroll: true });
      }
    };
  }, []);

  const inside = (
    <>
      <div className={styles.body}>{children}</div>
      {footer ? (
        <div className={styles.foot} data-pinned>
          {footer}
        </div>
      ) : null}
    </>
  );
  return (
    <dialog
      ref={element}
      tabIndex={-1}
      className={cx(styles.dialog, size !== "medium" && styles[size])}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Escape y el botón de atrás de Android llegan aquí.
        if (event.target === event.currentTarget && event.cancelable) {
          event.preventDefault();
          void close();
        }
      }}
      onClose={(event) => {
        // Tras varios seguidos el navegador ya no pregunta y la cierra él. Vuelve a salir para no perder lo escrito.
        if (event.target === event.currentTarget && !event.currentTarget.open) {
          event.currentTarget.showModal();
          void close();
        }
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && outside(event.currentTarget, event)) {
          void close();
        }
      }}
    >
      <div className={styles.head}>
        <div>
          <h2 id={titleId}>{title}</h2>
          {lead ? <p>{lead}</p> : null}
        </div>
        <IconButton icon={X} label="Cerrar" onClick={() => void close()} />
      </div>
      {onSubmit ? (
        <form
          noValidate
          style={{ display: "contents" }}
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            event.stopPropagation();
            onSubmit();
          }}
        >
          {inside}
        </form>
      ) : (
        inside
      )}
    </dialog>
  );
}

/**
 * Un doble toque abre o cierra una ventana con el primero, y el segundo caía en lo que quedó
 * debajo del dedo: contestaba la pregunta sin leerla, o abría otra pantalla.
 */
function ignoreSecondTap() {
  const stop = (event: MouseEvent) => {
    if (event.detail > 1) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  for (const type of ["mousedown", "click"] as const) {
    window.addEventListener(type, stop, true);
    setTimeout(() => window.removeEventListener(type, stop, true), 600);
  }
}

function outside(dialog: HTMLElement, { clientX, clientY }: { clientX: number; clientY: number }) {
  const box = dialog.getBoundingClientRect();
  return clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom;
}

// ---------------------------------------------------------------------------
// Preguntas sueltas
// ---------------------------------------------------------------------------

export type Question = {
  /** Nombra a quién o qué le va a pasar: "¿Quitar a Luis Pérez de Planta Norte?". */
  title: string;
  body?: ReactNode;
  confirm: string;
  cancel?: string;
  /** Quita, revoca o cierra algo: el foco queda en Cancelar. */
  danger?: boolean;
};
export type TextQuestion = Question & {
  label: string;
  hint?: string;
  initial?: string;
  placeholder?: string;
  multiline?: boolean;
  /** Se puede dejar vacío. */
  optional?: boolean;
  maxLength?: number;
};

type Asked =
  | { id: number; kind: "confirm"; question: Question; answer: (value: boolean) => void }
  | { id: number; kind: "text"; question: TextQuestion; answer: (value: string | null) => void };

const asked = createStore<Asked[]>([]);
let lastId = 0;

export function confirmAction(question: Question): Promise<boolean> {
  return new Promise((answer) => asked.set((all) => [...all, { id: ++lastId, kind: "confirm", question, answer }]));
}

/** Null si la persona se arrepintió. */
export function askText(question: TextQuestion): Promise<string | null> {
  return new Promise((answer) => asked.set((all) => [...all, { id: ++lastId, kind: "text", question, answer }]));
}

/** La pregunta de siempre al salir con cambios. */
export const confirmLeave = () =>
  confirmAction({
    title: "¿Salir sin guardar?",
    body: "Lo que cambiaste se va a perder.",
    confirm: "Salir sin guardar",
    cancel: "Seguir aquí",
    danger: true
  });

/** Va una sola vez, en la raíz de la app. */
export function Questions() {
  const all = asked.use();
  return (
    <>
      {all.map((item) => (item.kind === "confirm" ? <Confirm key={item.id} item={item} /> : <Ask key={item.id} item={item} />))}
    </>
  );
}

const done = (id: number) => asked.set((all) => all.filter((item) => item.id !== id));

/** La pregunta es de la pantalla que la hizo: si se sale de ahí sin contestarla, se quita. */
function useCancelOnLeave(cancel: () => void) {
  const { path } = usePlace();
  const asker = useRef(path);
  useEffect(() => {
    if (path !== asker.current) {
      cancel();
    }
  });
}

function Confirm({ item }: { item: Extract<Asked, { kind: "confirm" }> }) {
  const { title, body, confirm, cancel = "Cancelar", danger } = item.question;
  const reply = (value: boolean) => {
    done(item.id);
    item.answer(value);
  };
  useCancelOnLeave(() => reply(false));
  return (
    <Dialog
      open
      size="small"
      title={title}
      onClose={() => reply(false)}
      footer={
        <>
          <Button onClick={() => reply(false)} {...(danger ? { "data-autofocus": true } : {})}>
            {cancel}
          </Button>
          <Button variant="primary" onClick={() => reply(true)} {...(danger ? {} : { "data-autofocus": true })}>
            {confirm}
          </Button>
        </>
      }
    >
      {typeof body === "string" ? <p>{body}</p> : body}
    </Dialog>
  );
}

function Ask({ item }: { item: Extract<Asked, { kind: "text" }> }) {
  const { title, body, confirm, cancel = "Cancelar", label, hint, initial = "", placeholder, multiline, optional, maxLength = 500 } = item.question;
  const [text, setText] = useState(initial);
  const [missing, setMissing] = useState(false);
  const reply = (value: string | null) => {
    done(item.id);
    item.answer(value);
  };
  useCancelOnLeave(() => reply(null));
  const Input = multiline ? TextArea : TextField;
  return (
    <Dialog
      open
      size="small"
      title={title}
      dirty={text.trim() !== initial.trim()}
      onClose={() => reply(null)}
      onSubmit={() => (text.trim() || optional ? reply(text.trim()) : setMissing(true))}
      footer={
        <>
          <Button onClick={() => reply(null)}>{cancel}</Button>
          <Button variant="primary" type="submit">
            {confirm}
          </Button>
        </>
      }
    >
      {body ? <div style={{ marginBottom: 16 }}>{body}</div> : null}
      <Input
        label={label}
        value={text}
        onChange={(value: string) => {
          setText(value);
          setMissing(false);
        }}
        optional={optional ?? false}
        maxLength={maxLength}
        autoFocus
        {...(hint ? { hint } : {})}
        {...(placeholder ? { placeholder } : {})}
        {...(missing ? { error: "Escríbelo para continuar." } : {})}
      />
    </Dialog>
  );
}
