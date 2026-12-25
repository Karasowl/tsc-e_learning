"use client";

/** Con qué entra la persona: contacto, contraseña y sesiones abiertas. Cada cosa se cambia en su propia ventana. */
import { useState, type ReactNode } from "react";
import { KeyRound } from "lucide-react";
import { api } from "@/lib/api";
import type { Me, MeInput } from "@/lib/contract";
import { useAction, type Action } from "@/lib/data";
import { phoneText } from "@/lib/format";
import { checkPush } from "@/lib/push";
import { can, keepMe, keepToken, useMe } from "@/lib/session";
import { Button, Card, confirmAction, Dialog, List, ListItem, PasswordField, Section, TextField } from "@/ui";
import { check, KeepWith, LooseProblem, shortPassword, useCorrection } from "./forms";
import styles from "./profile.module.css";

type Editing = "name" | "phone" | "email" | "password";

export function ProfileAccess() {
  const me = useMe();
  const [editing, setEditing] = useState<Editing | null>(null);
  const close = () => setEditing(null);
  const closeOthers = useAction(() => api.post<{ token: string }>("/me/logout-others"), {
    ok: "Listo. Solo quedó abierta la sesión de aquí.",
    onDone: ({ token }) => {
      keepToken(token);
      void checkPush();
    }
  });
  const askCloseOthers = async () => {
    const sure = await confirmAction({
      title: "¿Cerrar tus demás sesiones?",
      body: "Aquí sigues dentro. En los otros teléfonos y computadoras se te va a pedir tu contraseña.",
      confirm: "Cerrar sesiones"
    });
    if (sure) {
      void closeOthers.run();
    }
  };
  return (
    <Section title="Contacto y contraseña" icon={KeyRound} lead={waysIn(me)}>
      <Card flush>
        <List>
          {can(me, "PEOPLE_MANAGE") ? <ListItem title="Nombre" detail={me.name} onClick={() => setEditing("name")} /> : null}
          <ListItem title="Celular" detail={phoneText(me.phone) || "Agrégalo para entrar con él"} onClick={() => setEditing("phone")} />
          <ListItem
            title="Correo"
            detail={me.email ?? "Agrégalo para recuperar tu contraseña y recibir ahí tus avisos"}
            onClick={() => setEditing("email")}
          />
          <ListItem
            title="Contraseña"
            detail={me.hasPassword ? "Cámbiala si alguien más la sabe" : "No tienes. Crea una para no depender de Google"}
            onClick={() => setEditing("password")}
          />
          <ListItem
            title="Cerrar las demás sesiones"
            detail="Si perdiste un teléfono o dejaste tu cuenta abierta en otro lado"
            onClick={() => void askCloseOthers()}
          />
        </List>
      </Card>
      {editing === "name" ? <NameDialog me={me} onClose={close} /> : null}
      {editing === "phone" ? <PhoneDialog me={me} onClose={close} /> : null}
      {editing === "email" ? <EmailDialog me={me} onClose={close} /> : null}
      {editing === "password" ? <PasswordDialog me={me} onClose={close} /> : null}
    </Section>
  );
}

function waysIn({ phone, email, employeeCode }: Me): string {
  const ways = [phone && "tu celular", email && "tu correo", employeeCode && "tu número de empleado"].filter(Boolean);
  const last = ways.pop();
  return ways.length > 0 ? `Para entrar sirve ${ways.join(", ")} o ${last}.` : `Entras con ${last}.`;
}

/** Una ventana para cambiar una sola cosa. */
function Edit({
  title,
  lead,
  of,
  dirty,
  label = "Guardar",
  onSave,
  onClose,
  children
}: {
  title: string;
  lead?: string;
  of: Pick<Action<never, unknown>, "busy" | "problem">;
  dirty: boolean;
  label?: string;
  onSave: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const box = useCorrection<HTMLDivElement>(of.problem);
  return (
    <Dialog
      open
      size="small"
      title={title}
      lead={lead}
      dirty={dirty && !of.busy}
      onClose={onClose}
      onSubmit={onSave}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" busy={of.busy}>
            {label}
          </Button>
        </>
      }
    >
      <div ref={box} className={styles.fields}>
        {children}
        <LooseProblem of={of.problem} />
      </div>
    </Dialog>
  );
}

type Editor = { me: Me; onClose: () => void };

const useSave = (ok: string, onClose: () => void) =>
  useAction((input: MeInput) => api.put<Me>("/me", input), {
    inline: true,
    ok,
    onDone: (next) => {
      keepMe(next);
      onClose();
    }
  });

function NameDialog({ me, onClose }: Editor) {
  const [name, setName] = useState(me.name);
  const dirty = name.trim() !== me.name;
  const save = useSave("Nombre guardado.", onClose);
  return (
    <Edit
      title="Tu nombre"
      lead="Completo y como debe salir en tus constancias nuevas. Las que ya tienes no cambian."
      of={save}
      dirty={dirty}
      onSave={() => (dirty ? void save.run({ name: name.trim() }) : onClose())}
      onClose={onClose}
    >
      <TextField label="Nombre completo" autoComplete="name" autoCapitalize="words" autoFocus value={name} onChange={setName} error={save.fields.name} />
    </Edit>
  );
}

/** Con el celular y con el correo se entra: para cambiarlos se confirma quién es. */
function useConfirmation({ hasPassword }: Me) {
  const [password, setPassword] = useState("");
  return {
    input: hasPassword ? { currentPassword: password } : {},
    field: (error: string | undefined) =>
      hasPassword ? <PasswordField label="Tu contraseña actual" hint="Para confirmar que eres tú." value={password} onChange={setPassword} error={error} /> : null
  };
}

function PhoneDialog({ me, onClose }: Editor) {
  const [phone, setPhone] = useState(me.phone ?? "");
  const confirmation = useConfirmation(me);
  const dirty = phone.trim() !== (me.phone ?? "");
  const save = useSave(phone.trim() ? "Celular guardado. Ya puedes entrar con él." : "Quitamos tu celular.", onClose);
  return (
    <Edit
      title="Tu celular"
      of={save}
      dirty={dirty}
      onSave={() => (dirty ? void save.run({ phone: phone.trim() || null, ...confirmation.input }) : onClose())}
      onClose={onClose}
    >
      <TextField
        label="Celular"
        hint="A 10 dígitos."
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        autoFocus
        value={phone}
        onChange={setPhone}
        error={save.fields.phone}
      />
      {confirmation.field(save.fields.currentPassword)}
    </Edit>
  );
}

function EmailDialog({ me, onClose }: Editor) {
  const [email, setEmail] = useState(me.email ?? "");
  const confirmation = useConfirmation(me);
  const dirty = email.trim() !== (me.email ?? "");
  const save = useSave(email.trim() ? "Correo guardado. Ya puedes entrar con él." : "Quitamos tu correo.", onClose);
  return (
    <Edit
      title="Tu correo"
      lead="Ahí te llega el enlace si un día no puedes entrar."
      of={save}
      dirty={dirty}
      onSave={() => (dirty ? void save.run({ email: email.trim() || null, ...confirmation.input }) : onClose())}
      onClose={onClose}
    >
      <TextField
        label="Correo"
        type="email"
        inputMode="email"
        autoComplete="email"
        autoFocus
        value={email}
        onChange={setEmail}
        error={save.fields.email}
      />
      {confirmation.field(save.fields.currentPassword)}
    </Edit>
  );
}

function PasswordDialog({ me, onClose }: Editor) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const save = useAction(
    async () => {
      check({
        currentPassword: me.hasPassword && !current && "Escribe tu contraseña actual.",
        newPassword: shortPassword(next)
      });
      return api.post<{ token: string }>("/me/password", { newPassword: next, ...(me.hasPassword ? { currentPassword: current } : {}) });
    },
    {
      inline: true,
      ok: "Contraseña cambiada. En tus demás equipos hay que entrar otra vez.",
      onDone: ({ token }) => {
        keepToken(token);
        keepMe({ ...me, hasPassword: true });
        void checkPush();
        onClose();
      }
    }
  );
  return (
    <Edit
      title={me.hasPassword ? "Cambiar contraseña" : "Crear contraseña"}
      of={save}
      dirty={Boolean(current || next)}
      label="Guardar contraseña"
      onSave={() => void save.run()}
      onClose={onClose}
    >
      <KeepWith identifier={me.employeeCode ?? me.phone ?? me.email ?? ""} />
      {me.hasPassword ? (
        <PasswordField
          label="Tu contraseña actual"
          hint="¿No te acuerdas? Sal de tu cuenta y toca No puedo entrar."
          autoFocus
          value={current}
          onChange={setCurrent}
          error={save.fields.currentPassword}
        />
      ) : null}
      <PasswordField
        label="Tu contraseña nueva"
        hint="8 letras o números, o más."
        name="new-password"
        autoComplete="new-password"
        value={next}
        onChange={setNext}
        error={save.fields.newPassword}
      />
    </Edit>
  );
}
